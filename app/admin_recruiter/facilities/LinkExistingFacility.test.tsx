// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import LinkExistingFacility from "./LinkExistingFacility";
const state = vi.hoisted(() => ({ fetch: vi.fn(), linked: vi.fn(), denied: false, failedIds: [] as string[] }));
const data = {
  clients: [{ id: "client-a", name: "Client A" }, { id: "client-b", name: "Client B" }],
  facilities: [
    { id: "old-facility", clientId: "client-a", name: "Existing Facility", address: "123 Main" },
    { id: "free-facility", clientId: null, name: "Unassigned Facility", address: "789 Main" },
    { id: "same-client", clientId: "client-b", name: "Already Linked", address: "456 Main" },
  ],
};
beforeEach(() => {
  state.denied = false; state.failedIds = []; state.linked.mockReset().mockResolvedValue(undefined);
  state.fetch.mockReset().mockImplementation(async (url: string, init?: RequestInit) => {
    const denied = state.denied || state.failedIds.some(id => url.includes(`/${id}/`));
    return { ok: !denied, json: async () => denied ? { error: "Facility access denied" } : init?.method === "PUT" ? { linked: true } : data };
  });
  vi.stubGlobal("fetch", state.fetch);
});
async function open() {
  render(<LinkExistingFacility initialClientId="client-b" onLinked={state.linked} />);
  fireEvent.click(screen.getByRole("button", { name: "Link existing facilities" }));
  await screen.findByRole("checkbox", { name: /Existing Facility/ });
}
const confirmMove = () => fireEvent.click(screen.getByRole("checkbox", { name: "Move selected facilities and revoke previous access" }));
const writes = () => state.fetch.mock.calls.filter(([, init]) => init?.method === "PUT");

it("links an existing facility only after confirming the move and revocation", async () => {
  await open();
  fireEvent.click(screen.getByRole("checkbox", { name: /Existing Facility/ }));
  expect(screen.getByRole("combobox", { name: "Client", exact: true })).toBeDisabled();
  expect(screen.queryByRole("checkbox", { name: /Already Linked/ })).not.toBeInTheDocument();
  const submit = screen.getByRole("button", { name: "Link 1 facility", exact: true });
  expect(submit).toBeDisabled();
  expect(screen.getByText(/Moving them keeps their people assignments/)).toBeInTheDocument();
  confirmMove(); fireEvent.click(submit);
  await waitFor(() => expect(state.linked).toHaveBeenCalledWith("old-facility"));
  expect(state.fetch).toHaveBeenCalledWith("/api/admin/facilities/old-facility/client", expect.objectContaining({ method: "PUT", body: JSON.stringify({ clientId: "client-b", previousClientId: "client-a" }) }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("selects all eligible facilities and links them with one submission", async () => {
  await open();
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all available facilities" }));
  expect(screen.getByText("Existing facilities · 2 selected")).toBeInTheDocument();
  confirmMove();
  fireEvent.click(screen.getByRole("button", { name: "Link 2 facilities", exact: true }));
  await waitFor(() => expect(state.linked).toHaveBeenCalledOnce());
  expect(writes()).toHaveLength(2);
  expect(state.fetch).toHaveBeenCalledWith("/api/admin/facilities/free-facility/client", expect.objectContaining({ body: JSON.stringify({ clientId: "client-b", previousClientId: null }) }));
  expect(writes().some(([url]) => url.includes("same-client"))).toBe(false);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("keeps failed selections for retry without replaying successful links", async () => {
  await open(); state.failedIds = ["old-facility"];
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all available facilities" }));
  confirmMove(); fireEvent.click(screen.getByRole("button", { name: "Link 2 facilities" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("1 linked; 1 could not be linked");
  expect(screen.getByRole("checkbox", { name: /Existing Facility/ })).toBeChecked();
  expect(screen.queryByRole("checkbox", { name: /Unassigned Facility/ })).not.toBeInTheDocument();
  expect(state.linked).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Link 1 facility" })).toBeDisabled();
  state.failedIds = []; confirmMove();
  fireEvent.click(screen.getByRole("button", { name: "Link 1 facility" }));
  await waitFor(() => expect(state.linked).toHaveBeenCalledOnce());
  expect(writes().filter(([url]) => url.includes("free-facility"))).toHaveLength(1);
  expect(writes().filter(([url]) => url.includes("old-facility"))).toHaveLength(2);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("refreshes successful links when closing after a partial failure", async () => {
  await open(); state.failedIds = ["old-facility"];
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all available facilities" }));
  confirmMove(); fireEvent.click(screen.getByRole("button", { name: "Link 2 facilities" }));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Close", exact: true }));
  await waitFor(() => expect(state.linked).toHaveBeenCalledWith("free-facility"));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("keeps the dialog open when the server rejects all links", async () => {
  await open(); state.denied = true;
  fireEvent.click(screen.getByRole("checkbox", { name: /Existing Facility/ }));
  confirmMove(); fireEvent.click(screen.getByRole("button", { name: "Link 1 facility" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Facility access denied");
  expect(state.linked).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});

it("clears move confirmation when the selection changes and supports deselect all", async () => {
  await open();
  fireEvent.click(screen.getByRole("checkbox", { name: /Existing Facility/ }));
  confirmMove();
  fireEvent.click(screen.getByRole("checkbox", { name: /Unassigned Facility/ }));
  expect(screen.getByRole("button", { name: "Link 2 facilities" })).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all available facilities" }));
  expect(screen.getByText("Existing facilities · 0 selected")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Link 0 facilities" })).toBeDisabled();
  expect(screen.queryByRole("checkbox", { name: "Move selected facilities and revoke previous access" })).not.toBeInTheDocument();
});

it("cancels without changing any facility", async () => {
  await open(); fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  expect(writes()).toHaveLength(0);
  expect(state.linked).not.toHaveBeenCalled();
});