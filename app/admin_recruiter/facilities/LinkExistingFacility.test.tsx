// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import LinkExistingFacility from "./LinkExistingFacility";
const state = vi.hoisted(() => ({ fetch: vi.fn(), linked: vi.fn(), denied: false }));
const data = { clients: [{ id: "client-a", name: "Client A" }, { id: "client-b", name: "Client B" }], facilities: [{ id: "old-facility", clientId: "client-a", name: "Existing Facility", address: "123 Main" }, { id: "same-client", clientId: "client-b", name: "Already Linked", address: "456 Main" }] };
beforeEach(() => {
  state.denied = false; state.linked.mockReset().mockResolvedValue(undefined);
  state.fetch.mockReset().mockImplementation(async (_url: string, init?: RequestInit) => ({ ok: !state.denied, json: async () => state.denied ? { error: "Facility access denied" } : init?.method === "PUT" ? { linked: true } : data }));
  vi.stubGlobal("fetch", state.fetch);
});
async function open() {
  render(<LinkExistingFacility initialClientId="client-b" onLinked={state.linked} />);
  fireEvent.click(screen.getByRole("button", { name: "Link existing facility" }));
  await screen.findByRole("option", { name: /Existing Facility/ });
  fireEvent.change(screen.getByRole("combobox", { name: "Existing facility", exact: true }), { target: { value: "old-facility" } });
}
it("links an existing facility only after explicitly confirming the move and revocation", async () => {
  await open();
  expect(screen.getByRole("combobox", { name: "Client", exact: true })).toBeDisabled();
  expect(screen.queryByRole("option", { name: /Already Linked/ })).not.toBeInTheDocument();
  const submit = screen.getByRole("button", { name: "Link facility", exact: true });
  expect(submit).toBeDisabled();
  expect(screen.getByText(/Moving it keeps its people assignments/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: "Move this facility and revoke previous access" }));
  fireEvent.click(submit);
  await waitFor(() => expect(state.linked).toHaveBeenCalledWith("old-facility"));
  expect(state.fetch).toHaveBeenCalledWith("/api/admin/facilities/old-facility/client", expect.objectContaining({ method: "PUT", body: JSON.stringify({ clientId: "client-b", previousClientId: "client-a" }) }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
it("keeps the dialog open when the server rejects the move", async () => {
  await open(); state.denied = true;
  fireEvent.click(screen.getByRole("checkbox")); fireEvent.click(screen.getByRole("button", { name: "Link facility", exact: true }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Facility access denied");
  expect(state.linked).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});
it("cancels without changing any facility", async () => {
  await open(); fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  expect(state.fetch.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
});
