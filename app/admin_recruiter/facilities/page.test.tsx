import { createCacheTestWrapper } from "@/lib/caching/test-wrapper";
const render: typeof baseRender = (ui, options) => baseRender(ui, { wrapper: createCacheTestWrapper(), ...options });
// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render as baseRender, screen, waitFor } from "@testing-library/react";
import Page from "./FacilitiesPageClient";
const mocks = vi.hoisted(() => ({ fetch: vi.fn(), editable: true, archived: false }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/admin/hooks/use-staff-module-access", () => ({ useModulePermission: () => ({ canEdit: mocks.editable, canDelete: mocks.editable }) }));
vi.mock("@/app/admin_recruiter/components/CreateFacilityModal", () => ({ default: () => null }));
vi.mock("@/app/admin_recruiter/components/AssignCandidateToFacilityModal", () => ({ default: () => null }));
vi.mock("@/app/admin_recruiter/components/CandidatesListShell", () => ({ CandidatesViewToggle: () => null }));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));
const facility = { id: "11111111-1111-4111-8111-111111111111", name: "Facility One", address: "123 Main Street", phone: "9195550100", createdAt: "2026-11-01", assignedCount: 0 };
beforeEach(() => {
  mocks.editable = true; mocks.archived = false;
  mocks.fetch.mockReset().mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") {
      const body = JSON.parse(String(init.body));
      if (body.action === "archive") mocks.archived = true;
      if (body.action === "restore") mocks.archived = false;
      return { ok: true, json: async () => ({ facility }) };
    }
    if (url.includes("/roster?options=1")) return { ok: true, json: async () => ({ people: [{ id: "22222222-2222-4222-8222-222222222222", kind: "applicant", first_name: "Existing", last_name: "Applicant", job_role: "Nurse", status: "new" }] }) };
    if (url.includes("/roster")) return { ok: true, json: async () => ({ facilities: [{ ...facility, client_id: "client", can_manage_assignments: false }], people: [], managers: [], activity: [], isManager: false }) };
    return { ok: true, json: async () => url.includes("/assignments") ? { workers: [] } : { facilities: url.includes("archived=1") === mocks.archived ? [facility] : [] } };
  });
  vi.stubGlobal("fetch", mocks.fetch);
  vi.stubGlobal("confirm", vi.fn(() => true));
});
async function selectFacility() { fireEvent.click((await screen.findByText("Facility One")).closest("button")!); }
describe("facility management actions", () => {
  it("lists locations in the mockup table with client, address, departments, workers, and status", async () => {
    render(<Page />);
    expect(await screen.findByRole("heading", { name: "Locations" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Search Locations or cities")).toBeInTheDocument();
    expect(await screen.findByRole("columnheader", { name: "Location" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Address · city" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Departments" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Active workers" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Facility One" })).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
  });

  it("shows applicant assignment in the selected facility panel before shift assignments", async () => {
    render(<Page />); await selectFacility();
    const action = await screen.findByRole("button", { name: "Assign applicant", exact: true });
    expect(screen.getByRole("tab", { name: "Applicants" })).toHaveAttribute("aria-selected", "true");
    const panel = action.closest("section")!.parentElement!;
    expect(panel).toContainElement(screen.getByText("Shift worker assignments (0)"));
    expect(screen.getByText("Shift worker assignments (0)").closest("details")?.open).toBe(false);
    fireEvent.click(action);
    fireEvent.change(await screen.findByRole("combobox", { name: "Choose person to assign" }), { target: { value: "22222222-2222-4222-8222-222222222222" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm assignment" }));
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledWith(`/api/admin/facilities/${facility.id}/roster`, expect.objectContaining({ method: "POST", body: JSON.stringify({ kind: "applicant", personId: "22222222-2222-4222-8222-222222222222" }) })));
  });
  it("saves a rename and phone edit through the scoped facility endpoint", async () => {
    render(<Page />); await selectFacility();
    fireEvent.click(screen.getByRole("button", { name: "Edit location" }));
    fireEvent.change(screen.getByLabelText("Location name"), { target: { value: "Renamed Facility" } });
    fireEvent.click(screen.getByRole("button", { name: "Save location" }));
    await screen.findByRole("button", { name: "Edit location" });
    expect(mocks.fetch).toHaveBeenCalledWith(`/api/admin/facilities/${facility.id}`, expect.objectContaining({ method: "PATCH", body: JSON.stringify({ action: "edit", name: "Renamed Facility", phone: facility.phone, timezone: "America/New_York", clockInRadiusMeters: 150, status: "active", departments: [] }) }));
  });
  it("supports archive and restore while withholding new assignments in the archive view", async () => {
    render(<Page />); await selectFacility();
    fireEvent.click(screen.getByRole("button", { name: "Archive location" }));
    await screen.findByRole("button", { name: "Show archived locations" });
    fireEvent.click(screen.getByRole("button", { name: "Show archived locations" }));
    await selectFacility();
    expect(screen.queryByRole("button", { name: "Assign shift worker" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Restore location" }));
    expect(mocks.fetch).toHaveBeenCalledWith(`/api/admin/facilities/${facility.id}`, expect.objectContaining({ method: "PATCH", body: expect.stringContaining('"restore"') }));
  });
  it("keeps edit and archive actions hidden from read-only staff", async () => {
    mocks.editable = false;
    render(<Page />); await selectFacility();
    expect(screen.queryByRole("button", { name: "Edit location" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Archive location" })).not.toBeInTheDocument();
  });
});
