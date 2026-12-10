// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ClientPortalView from "./ClientPortalView";
import { CLIENT_PORTAL_VIEWS } from "@/lib/facilities/client-portal-nav";

vi.mock("@/app/admin_recruiter/my-facilities/FacilityPersonProfile", () => ({ default: ({ person }: { person: { first_name: string } }) => <div data-testid="profile">{person.first_name}</div> }));
const data = {
  client: { name: "Care Client" }, facilities: [{ id: "north", name: "North Clinic" }, { id: "south", name: "South Clinic" }],
  people: [{ id: "a", facility_id: "north", person_id: "candidate", kind: "applicant", first_name: "Alex", last_name: "Candidate", assigned_at: "2026-12-10" },
    { id: "w", facility_id: "south", person_id: "worker", kind: "worker", first_name: "Sam", last_name: "Worker", assigned_at: "2026-12-10" }],
  managers: [{ user_id: "manager", facility_id: "north", first_name: "Pat", last_name: "Manager" }],
  activity: [{ id: "event", facility_id: "north", occurred_at: "2026-12-10T00:00:00Z", action: "facility_people.insert" }],
  timesheetEntries: [{ id: "time", facility_id: "south", worker_id: "worker", work_date: "2026-12-10", regular_minutes: 480, overtime_minutes: 60, break_minutes: 30 }],
  portalUser: { id: "self", first_name: "Client", last_name: "User" },
};
function mockFetch() { const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => data }); vi.stubGlobal("fetch", fetch); return fetch; }
afterEach(() => { vi.unstubAllGlobals(); });

it.each(CLIENT_PORTAL_VIEWS)("opens $label with the correct data endpoint", async view => {
  const fetch = mockFetch(); render(<ClientPortalView view={view.key} />);
  expect(screen.getByRole("heading", { name: view.label })).toBeInTheDocument();
  await screen.findByText("Care Client · Your assigned facilities");
  expect(fetch).toHaveBeenCalledWith(`/api/admin/facility-portal?view=${view.key}`, expect.objectContaining({ cache: "no-store" }));
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});
it("filters candidates by facility and search and opens the scoped profile", async () => {
  mockFetch(); render(<ClientPortalView view="candidates" />);
  fireEvent.click(await screen.findByRole("button", { name: "Alex Candidate" }));
  expect(screen.getByTestId("profile")).toHaveTextContent("Alex");
  expect(screen.queryByText("Sam Worker")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Filter by facility"), { target: { value: "south" } });
  expect(screen.queryByRole("button", { name: "Alex Candidate" })).not.toBeInTheDocument();
  expect(screen.queryByTestId("profile")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Filter by facility"), { target: { value: "" } });
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "nobody" } });
  expect(screen.queryByRole("button", { name: "Alex Candidate" })).not.toBeInTheDocument();
});
it("shows facility-specific daily hours and applies the facility filter", async () => {
  mockFetch(); render(<ClientPortalView view="timesheets" />);
  expect(await screen.findByText("8.00 h")).toBeInTheDocument();
  expect(screen.getByText("1.00 h")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Filter by facility"), { target: { value: "north" } });
  expect(screen.queryByText("Sam Worker")).not.toBeInTheDocument();
});
it("removes data and the open profile when access is revoked", async () => {
  const fetch = mockFetch(); render(<ClientPortalView view="candidates" />);
  fireEvent.click(await screen.findByRole("button", { name: "Alex Candidate" }));
  fetch.mockResolvedValue({ ok: false, json: async () => ({ error: "Facility access denied" }) });
  fireEvent.focus(window);
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Facility access denied"));
  expect(screen.queryByText("Alex Candidate")).not.toBeInTheDocument();
  expect(screen.queryByTestId("profile")).not.toBeInTheDocument();
});
