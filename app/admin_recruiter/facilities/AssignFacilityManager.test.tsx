// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import AssignFacilityManager from "./AssignFacilityManager";
const state = vi.hoisted(() => ({ canEdit: true, fetch: vi.fn(), assigned: vi.fn(), clientId: "client-a", existing: [] as { facilityId: string; canManageAssignments: boolean }[], getDenied: false, putDenied: false, users: [] as object[] }));
vi.mock("@/lib/admin/hooks/use-staff-module-access", () => ({ useModulePermission: (key: string) => ({ canEdit: key === "settings_company" && state.canEdit }) }));
const facility = { id: "facility-a", client_id: "client-a", name: "Riverside", address: "123 Main", phone: null, can_manage_assignments: false };
const manager = { userId: "manager-a", role: "facility_manager", status: "active", name: "Jamie Manager", email: "manager@example.test" };
beforeEach(() => {
  state.canEdit = true; state.clientId = "client-a"; state.getDenied = false; state.putDenied = false;
  state.existing = [{ facilityId: "other-facility", canManageAssignments: true }];
  state.users = [manager]; state.assigned.mockReset().mockResolvedValue(undefined);
  state.fetch.mockReset().mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === "/api/admin/users") return { ok: true, json: async () => ({ users: state.users }) };
    if (init?.method === "PUT") return { ok: !state.putDenied, json: async () => state.putDenied ? { error: "Facility access denied" } : {} };
    return { ok: !state.getDenied, json: async () => state.getDenied ? { error: "Facility access denied" } : { clientId: state.clientId, facilities: state.existing, availableFacilities: [{ id: facility.id, clientId: facility.client_id }] } };
  });
  vi.stubGlobal("fetch", state.fetch);
});
function mount(assignedUserIds: string[] = []) { render(<AssignFacilityManager facility={facility} assignedUserIds={assignedUserIds} onAssigned={state.assigned} />); }
async function choose() {
  fireEvent.click(screen.getByRole("button", { name: "Assign Facility Manager", exact: true }));
  await screen.findByRole("option", { name: /Jamie Manager/ });
  fireEvent.change(screen.getByRole("combobox", { name: "Facility Manager", exact: true }), { target: { value: "manager-a" } });
}
function submit() { fireEvent.click(screen.getByRole("button", { name: "Confirm assignment", exact: true })); }
it("adds read-only access to this facility while preserving other grants", async () => {
  mount(); await choose(); submit();
  await waitFor(() => expect(state.assigned).toHaveBeenCalledOnce());
  expect(state.fetch).toHaveBeenCalledWith("/api/admin/users/manager-a/facility-access", expect.objectContaining({ method: "PUT", body: JSON.stringify({ clientId: "client-a", facilities: [...state.existing, { facilityId: facility.id, canManageAssignments: false }] }) }));
  expect(screen.queryByRole("form", { name: "Assign Facility Manager" })).not.toBeInTheDocument();
});
it("lets an administrator explicitly allow assignment management at this facility", async () => {
  mount(); await choose(); fireEvent.click(screen.getByRole("checkbox")); submit();
  await waitFor(() => expect(state.assigned).toHaveBeenCalledOnce());
  const put = state.fetch.mock.calls.find(([, init]) => init?.method === "PUT")!;
  expect(JSON.parse(String(put[1].body)).facilities.at(-1)).toEqual({ facilityId: facility.id, canManageAssignments: true });
});
it("does not move a manager away from another client", async () => {
  state.clientId = "another-client"; mount(); await choose(); submit();
  expect(await screen.findByRole("alert")).toHaveTextContent("belongs to another client");
  expect(state.fetch.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
  expect(state.assigned).not.toHaveBeenCalled();
});
it("does not overwrite an assignment that appeared while the form was open", async () => {
  mount(); await choose(); state.existing.push({ facilityId: facility.id, canManageAssignments: true }); submit();
  expect(await screen.findByRole("alert")).toHaveTextContent("already assigned");
  expect(state.fetch.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
});
it("stops when access has been revoked", async () => {
  mount(); await choose(); state.getDenied = true; submit();
  expect(await screen.findByRole("alert")).toHaveTextContent("Facility access denied");
  expect(state.fetch.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
});
it("keeps the selection visible if the server rejects the update", async () => {
  state.putDenied = true; mount(); await choose(); submit();
  expect(await screen.findByRole("alert")).toHaveTextContent("Facility access denied");
  expect(screen.getByRole("combobox")).toHaveValue("manager-a");
  expect(state.assigned).not.toHaveBeenCalled();
});
it("requires company user-management edit access", () => {
  state.canEdit = false; mount();
  expect(screen.queryByRole("button", { name: "Assign Facility Manager" })).not.toBeInTheDocument();
  expect(state.fetch).not.toHaveBeenCalled();
});
it("filters out suspended accounts, other staff roles, and already assigned managers", async () => {
  state.users = [manager, { ...manager, userId: "suspended", name: "Suspended", status: "suspended" }, { ...manager, userId: "admin", name: "Admin", role: "admin" }, { ...manager, userId: "pending", name: "Pending Manager", status: "pending" }];
  mount(["manager-a"]); fireEvent.click(screen.getByRole("button", { name: "Assign Facility Manager" }));
  await screen.findByRole("option", { name: /Pending Manager/ });
  expect(screen.queryByRole("option", { name: /Suspended|Admin|Jamie Manager/ })).not.toBeInTheDocument();
});

it("assigns Client logins with no management permission option", async () => {
  state.users = [{ ...manager, role: "client_portal" }];
  render(<AssignFacilityManager portalRole="client_portal" facility={facility} assignedUserIds={[]} onAssigned={state.assigned} />);
  fireEvent.click(screen.getByRole("button", { name: "Assign Client", exact: true }));
  await screen.findByRole("option", { name: /Jamie Manager/ });
  fireEvent.change(screen.getByRole("combobox", { name: "Client", exact: true }), { target: { value: "manager-a" } });
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  submit();
  await waitFor(() => expect(state.assigned).toHaveBeenCalledOnce());
  const put = state.fetch.mock.calls.find(([, init]) => init?.method === "PUT")!;
  expect(JSON.parse(String(put[1].body)).facilities.at(-1).canManageAssignments).toBe(false);
});
