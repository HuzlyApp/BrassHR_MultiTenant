// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
const m = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
import Panel from "./RolePermissionsPanel";
beforeEach(() => { m.fetch.mockReset(); m.fetch.mockResolvedValue({ ok: true, json: async () => ({ roles: [] }) }); vi.stubGlobal("fetch", m.fetch); });
it("shows verified server roles without repeating the API request", async () => {
  render(<Panel canEdit canDelete initialRoles={[{ roleKey: "custom", label: "Seeded role", description: "Fresh", isAdmin: false, isSystem: false, userCount: 2, permissions: [] }]} />);
  expect(await screen.findByText("Seeded role")).toBeInTheDocument(); expect(m.fetch).not.toHaveBeenCalled();
});
it("falls back to the API when no seed is available", async () => {
  render(<Panel canEdit canDelete />); await waitFor(() => expect(m.fetch).toHaveBeenCalledWith("/api/admin/roles"));
});
