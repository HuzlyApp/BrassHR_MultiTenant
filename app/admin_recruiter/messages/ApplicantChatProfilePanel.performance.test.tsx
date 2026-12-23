// @vitest-environment happy-dom
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ApplicantChatProfilePanel from "./ApplicantChatProfilePanel";

afterEach(() => vi.unstubAllGlobals());
describe("chat profile cancellation", () => {
  it("renders contact details from the existing profile contract", async () => {
    const fetchMock = vi.fn(async () => Response.json({ worker: { first_name: "QA", last_name: "Worker", address1: "10 Main St", city: "Austin", state: "TX", zip: "78701", email: "qa@example.test" } }));
    vi.stubGlobal("fetch", fetchMock);
    render(<ApplicantChatProfilePanel workerId="w1" applicantName="Fallback" />);
    await screen.findByText("QA Worker");
    expect(screen.getByText("10 Main St \u00b7 Austin, TX, 78701")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith("/api/admin/worker-profile?workerId=w1", expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("aborts an old candidate request and ignores its late response", async () => {
    let resolveOld!: (value: Response) => void;
    const fetchMock = vi.fn().mockImplementationOnce(() => new Promise<Response>(resolve => { resolveOld = resolve; })).mockResolvedValueOnce(Response.json({ worker: { first_name: "New", last_name: "Candidate" } }));
    vi.stubGlobal("fetch", fetchMock);
    const view = render(<ApplicantChatProfilePanel workerId="old" applicantName="Old" />);
    const oldSignal = fetchMock.mock.calls[0][1].signal as AbortSignal;
    view.rerender(<ApplicantChatProfilePanel workerId="new" applicantName="New" />);
    await screen.findByText("New Candidate");
    expect(oldSignal.aborted).toBe(true);
    resolveOld(Response.json({ worker: { first_name: "Stale", last_name: "Candidate" } }));
    await waitFor(() => expect(screen.queryByText("Stale Candidate")).toBeNull());
    const newSignal = fetchMock.mock.calls[1][1].signal as AbortSignal;
    view.unmount();
    expect(newSignal.aborted).toBe(true);
  });
});
