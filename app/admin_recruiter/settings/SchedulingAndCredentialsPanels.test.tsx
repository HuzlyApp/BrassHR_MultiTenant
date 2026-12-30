// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render as baseRender, screen, waitFor } from "@testing-library/react";
import { createCacheTestWrapper } from "@/lib/caching/test-wrapper";
import SchedulingRulesPanel from "./SchedulingRulesPanel";
import CredentialTypesPanel from "./CredentialTypesPanel";

const render: typeof baseRender = (ui, options) =>
  baseRender(ui, { wrapper: createCacheTestWrapper(), ...options });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Admin Settings: SchedulingRulesPanel & CredentialTypesPanel", () => {
  it("loads and toggles scheduling rules via /api/admin/scheduling/rules", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/admin/scheduling/rules") && init?.method === "PATCH") {
        return Response.json({
          ok: true,
          rules: {
            tenantId: "tenant-a",
            availabilityFeedsAutoFill: false,
            requireApprovedCredentials: true,
            availabilityChangesImmediate: true,
            maxHoursPerWeekDefault: 40,
            updatedAt: "2026-12-30T00:00:00Z",
          },
        });
      }
      return Response.json({
        canManage: true,
        rules: {
          tenantId: "tenant-a",
          availabilityFeedsAutoFill: true,
          requireApprovedCredentials: true,
          availabilityChangesImmediate: true,
          maxHoursPerWeekDefault: 40,
          updatedAt: null,
        },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<SchedulingRulesPanel />);
    const toggle = await screen.findByRole("switch", { name: "Worker availability feeds auto-fill" });
    expect(toggle).toHaveAttribute("aria-checked", "true");

    fireEvent.click(toggle);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/scheduling/rules",
        expect.objectContaining({ method: "PATCH" }),
      );
    });
    expect(toggle).toHaveAttribute("aria-checked", "false");
  });

  it("loads, adds, and deletes credential rules via /api/admin/scheduling/credentials-config", async () => {
    let rules = [
      { id: "r1", facilityId: null, positionTitle: "RN", credentialName: "BLS", isMandatory: true },
    ];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/admin/scheduling/credentials-config") && init?.method === "POST") {
        rules = [
          ...rules,
          { id: "r2", facilityId: "fac-1", positionTitle: "CNA", credentialName: "TB Test", isMandatory: true },
        ];
        return Response.json({ rule: rules[1] }, { status: 201 });
      }
      if (url.includes("/api/admin/scheduling/credentials-config") && init?.method === "DELETE") {
        rules = rules.filter((r) => !url.includes(r.id));
        return Response.json({ deleted: true });
      }
      return Response.json({
        rules,
        facilities: [{ id: "fac-1", name: "Raleigh Care" }],
        positions: ["RN", "CNA"],
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<CredentialTypesPanel canEdit />);
    expect(await screen.findByText("BLS")).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "All locations" })).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("e.g. BLS, RN License"), { target: { value: "TB Test" } });
    fireEvent.change(screen.getByPlaceholderText("e.g. RN, LPN, CNA"), { target: { value: "CNA" } });
    fireEvent.click(screen.getByRole("button", { name: "Location scope" }));
    fireEvent.click(await screen.findByRole("option", { name: "Raleigh Care" }));
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("TB Test")).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Raleigh Care" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Remove TB Test for CNA" }));
    await waitFor(() => {
      expect(screen.queryByText("TB Test")).not.toBeInTheDocument();
    });
  });
});
