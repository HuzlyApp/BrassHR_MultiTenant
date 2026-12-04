// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import AdminHeaderSearch from "./AdminHeaderSearch";

const mocks = vi.hoisted(() => ({ push: vi.fn(), fetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
beforeEach(() => {
  mocks.push.mockReset();
  mocks.fetch.mockReset();
  vi.stubGlobal("fetch", mocks.fetch);
});
const person = (id: string, label: string, workerId: string) => ({
  id, label, kind: "person", description: "Candidate", href: `/admin_recruiter/new/profile/${workerId}`,
});

it("opens the highlighted person's worker profile with Enter", async () => {
  mocks.fetch.mockResolvedValue({ ok: true, json: async () => ({ people: [person("auth-user", "Jane Doe", "worker-jane")] }) });
  render(<AdminHeaderSearch />);
  const input = screen.getByRole("searchbox");
  fireEvent.change(input, { target: { value: "Jane" } });
  const option = await screen.findByRole("option", { name: /Jane Doe/ });
  await waitFor(() => expect(option).toHaveAttribute("aria-selected", "true"));
  fireEvent.keyDown(input, { key: "Enter" });
  expect(mocks.push).toHaveBeenCalledExactlyOnceWith("/admin_recruiter/new/profile/worker-jane");
});

it("keeps the newest results when an older response body finishes after cancellation", async () => {
  let finishOld!: (payload: unknown) => void;
  const oldBody = new Promise(resolve => { finishOld = resolve; });
  mocks.fetch.mockImplementation(async (url: string) => ({
    ok: true,
    json: () => url.endsWith("Jane") ? oldBody : Promise.resolve({ people: [person("john-user", "John Smith", "worker-john")] }),
  }));
  render(<AdminHeaderSearch />);
  const input = screen.getByRole("searchbox");
  fireEvent.change(input, { target: { value: "Jane" } });
  await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(1));
  fireEvent.change(input, { target: { value: "John" } });
  await screen.findByRole("option", { name: /John Smith/ });
  await act(async () => { finishOld({ people: [person("jane-user", "Jane Doe", "worker-jane")] }); });
  expect(screen.queryByRole("option", { name: /Jane Doe/ })).toBeNull();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(mocks.push).toHaveBeenCalledExactlyOnceWith("/admin_recruiter/new/profile/worker-john");
});
