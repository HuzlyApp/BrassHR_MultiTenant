// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import FacilityManagerFacilities from "./FacilityManagerFacilities";
vi.mock("./FacilityRoster", () => ({ default: ({ facilityId, manager }: { facilityId?: string; manager?: boolean }) => <div data-testid="roster">{manager ? "Manager" : "Staff"}:{facilityId || "all"}</div> }));
afterEach(() => vi.unstubAllGlobals());
it("shows the existing location cards using only the scoped manager endpoint", async () => {
  const fetcher = vi.fn(async () => ({ ok: true, json: async () => ({ facilities: [{ id: "assigned", name: "Assigned Facility", address: "123 Main", can_manage_assignments: false }] }) }));
  vi.stubGlobal("fetch", fetcher);
  render(<FacilityManagerFacilities />);
  expect(screen.getByRole("heading", { name: "Locations" })).toBeInTheDocument();
  fireEvent.click(await screen.findByRole("button", { name: /Assigned Facility/ }));
  expect(screen.getByTestId("roster")).toHaveTextContent("Manager:assigned");
  expect(screen.queryByRole("button", { name: "Create Facility" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Edit facility" })).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledWith("/api/admin/facility-portal", expect.objectContaining({ cache: "no-store" }));
  fireEvent.change(screen.getByRole("searchbox", { name: "Search facilities" }), { target: { value: "other" } });
  await waitFor(() => expect(screen.queryByRole("button", { name: /Assigned Facility/ })).not.toBeInTheDocument());
  expect(screen.getByText("No facilities match your search.")).toBeInTheDocument();
});
