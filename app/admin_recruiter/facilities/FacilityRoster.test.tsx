// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FacilityRoster from "./FacilityRoster";
vi.mock("@/lib/admin/hooks/use-staff-module-access", () => ({ useModulePermission: () => ({ canEdit: true }) }));
const state = vi.hoisted(() => ({ exportCsv: vi.fn(), fetch: vi.fn() }));
vi.mock("@/lib/admin/export-list-download", () => ({ exportRowsAsCsv: state.exportCsv }));
const data = {
  facilities: [{ id: "a", client_id: "client", name: "A", can_manage_assignments: false }],
  people: [{ id: "assignment", facility_id: "a", person_id: "person", kind: "applicant", first_name: "Approved", last_name: "Person", job_role: "Nurse", status: "new", location: "City", assigned_at: "2026-12-01T00:00:00Z", assignment_status: "assigned" }],
  managers: [], activity: [], isManager: true,
};
beforeEach(() => { state.exportCsv.mockReset(); state.fetch.mockReset().mockResolvedValue({ ok: true, json: async () => data }); vi.stubGlobal("fetch", state.fetch); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe("facility roster", () => {
  it("opens an assigned name in the restricted profile and returns to the list", async () => {
    render(<FacilityRoster manager facilityId="a" />);
    await screen.findByRole("button", { name: "Approved Person" });
    state.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ profile: { first_name: "Approved", last_name: "Person" }, files: [] }) });
    fireEvent.click(screen.getByRole("button", { name: "Approved Person" }));
    expect(await screen.findByRole("tab", { name: "Main Profile" })).toBeInTheDocument();
    expect(screen.getAllByRole("tab")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Back to list" }));
    expect(screen.getByRole("button", { name: "Approved Person" })).toBeInTheDocument();
  });

  it("shows separate searchable tabs and keeps a read-only manager free of assignment controls", async () => {
    render(<FacilityRoster manager facilityId="a" />);
    expect(await screen.findByText("Approved Person")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Assign applicant", exact: true })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Facility Managers" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search assigned people"), { target: { value: "unmatched" } });
    expect(screen.queryByText("Approved Person")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Workers" }));
    expect(screen.getByText("No assigned records match your filters.")).toBeInTheDocument();
  });
  it("reauthorizes export and clears previously visible people when access was revoked", async () => {
    render(<FacilityRoster manager facilityId="a" />);
    await screen.findByText("Approved Person");
    state.fetch.mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Facility access denied" }) });
    fireEvent.click(screen.getByRole("button", { name: "Export visible records" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Facility access denied");
    expect(screen.queryByText("Approved Person")).not.toBeInTheDocument();
    expect(state.exportCsv).not.toHaveBeenCalled();
  });
  it("exports the fresh filtered projection rather than stale data", async () => {
    render(<FacilityRoster manager facilityId="a" />);
    await screen.findByText("Approved Person");
    state.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ ...data, people: [] }) });
    fireEvent.click(screen.getByRole("button", { name: "Export visible records" }));
    await waitFor(() => expect(state.exportCsv).toHaveBeenCalledWith([], expect.any(Array), "facility-assignments.csv"));
  });
});

it("offers manager assignment from the facility's manager tab", async () => {
  render(<FacilityRoster facilityId="a" />);
  await screen.findByText("Approved Person");
  fireEvent.click(screen.getByRole("tab", { name: "Facility Managers" }));
  expect(screen.getByRole("button", { name: "Assign Facility Manager", exact: true })).toBeInTheDocument();
});

it("shows Client managers and people while hiding assignment and user-management controls", async () => {
  state.fetch.mockResolvedValue({ ok: true, json: async () => ({ ...data, managers: [{ user_id: "m", facility_id: "a", first_name: "Alex", last_name: "Manager", assigned_at: "2026-12-01" }], facilities: data.facilities.map(f => ({ ...f, can_manage_assignments: true })) }) });
  render(<FacilityRoster manager clientOnly facilityId="a" />);
  await screen.findByText("Approved Person");
  fireEvent.click(screen.getByRole("tab", { name: "Facility Managers" }));
  expect(screen.getByText(/Alex Manager/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Assign Facility Manager" })).not.toBeInTheDocument();
  expect(screen.queryByText(/Manage each manager/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: "Applicants" }));
  expect(screen.queryByRole("button", { name: "Assign applicant" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Unassign" })).not.toBeInTheDocument();
});
