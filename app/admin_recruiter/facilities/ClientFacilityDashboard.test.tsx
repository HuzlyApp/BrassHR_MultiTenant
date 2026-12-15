// @vitest-environment happy-dom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import ClientFacilityDashboard from "./ClientFacilityDashboard";
import type { FacilityWorkspace } from "@/lib/facilities/workspace-types";
vi.mock("./FacilityRoster", () => ({ default: ({ facilityId, clientOnly }: { facilityId: string; clientOnly: boolean }) => <div data-testid="roster">{facilityId}:{clientOnly ? "read-only" : "staff"}</div> }));
const workspace = {
  client: { name: "Austin Care", id: "client" }, facilities: [{ id: "one", name: "North Clinic", address: "100 Main St" }, { id: "two", name: "South Clinic", address: "200 Main St" }],
  people: [{ facility_id: "one", person_id: "w", kind: "worker" }, { facility_id: "two", person_id: "w", kind: "worker" }, { facility_id: "one", person_id: "a", kind: "applicant" }],
  managers: [{ user_id: "m", facility_id: "one", first_name: "Alex", last_name: "Manager" }], activity: [], isManager: true, isClient: true,
} as FacilityWorkspace;
it("shows real overview counts, scoped facilities, and managers without mockup financial metrics", () => {
  const selected = vi.fn(); render(<ClientFacilityDashboard workspace={workspace} error="" selected="" onSelect={selected} />);
  expect(screen.getByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
  expect(screen.getByText(/Austin Care · Your assigned facilities/)).toBeInTheDocument();
  const metrics = within(screen.getByRole("region", { name: "Dashboard overview" }));
  expect(metrics.getByRole("heading", { name: "Workers" }).parentElement?.parentElement).toHaveTextContent("1");
  expect(screen.getByText("Alex Manager")).toBeInTheDocument();
  expect(screen.queryByTestId("roster")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /North Clinic/ })); expect(selected).toHaveBeenCalledWith("one");
  expect(screen.queryByText(/Spend MTD/)).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "South" } });
  expect(screen.queryByRole("button", { name: /North Clinic/ })).not.toBeInTheDocument();
});
it("opens only the selected facility roster in read-only client mode", () => {
  const selected = vi.fn(); render(<ClientFacilityDashboard workspace={workspace} error="" selected="two" onSelect={selected} />);
  expect(screen.getByTestId("roster")).toHaveTextContent("two:read-only");
  fireEvent.click(screen.getByRole("button", { name: "Back to overview" })); expect(selected).toHaveBeenCalledWith("");
});
it("hides all previously loaded records when access fails", () => {
  render(<ClientFacilityDashboard workspace={workspace} error="Facility access denied" selected="one" onSelect={() => {}} />);
  expect(screen.getByRole("alert")).toHaveTextContent("Facility access denied");
  expect(screen.queryByText("Alex Manager")).not.toBeInTheDocument(); expect(screen.queryByTestId("roster")).not.toBeInTheDocument();
});
