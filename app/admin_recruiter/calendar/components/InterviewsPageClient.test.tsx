// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import InterviewsPageClient from "./InterviewsPageClient";

vi.mock("./InterviewDetailSidebar", () => ({ InterviewDetailSidebar: () => null, InterviewListActionButtons: () => null }));
vi.mock("./InterviewSuccessModal", () => ({ InterviewSuccessModal: () => null }));
vi.mock("./ScheduleInterviewModal", () => ({ ScheduleInterviewModal: () => null }));
const response = (data = {}) => ({ ok: true, json: async () => ({ interviews: [], applicants: [], counts: { upcoming: 0, recent: 0 }, ...data }) });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("interview tab requests", () => {
  it("loads only the active candidate tab and sends the worker filter", async () => {
    const fetcher = vi.fn().mockResolvedValue(response());
    vi.stubGlobal("fetch", fetcher);
    render(<InterviewsPageClient workerId="candidate-a" embedded />);
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    expect(fetcher.mock.calls[0][0]).toBe("/api/admin/applicant-appointments?tab=upcoming&workerId=candidate-a");
    fireEvent.click(screen.getByRole("button", { name: /Recent/i }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    expect(fetcher.mock.calls[1][0]).toContain("tab=recent");
    fireEvent.click(screen.getByRole("button", { name: /Upcoming/i }));
    await waitFor(() => expect(screen.queryByLabelText("Loading interviews")).toBeNull());
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("ignores an obsolete response even when the transport ignores abort", async () => {
    let resolveFirst!: (value: unknown) => void;
    const fetcher = vi.fn().mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }))
      .mockResolvedValue(response());
    vi.stubGlobal("fetch", fetcher);
    render(<InterviewsPageClient workerId="candidate-a" embedded />);
    fireEvent.click(screen.getByRole("button", { name: /Recent/i }));
    await waitFor(() => expect(screen.queryByLabelText("Loading interviews")).toBeNull());
    expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);
    await act(async () => { resolveFirst({ ok: false, json: async () => ({ error: "obsolete failure" }) }); });
    expect(screen.queryByText("obsolete failure")).toBeNull();
  });

  it("opens a direct Recent URL without requesting Upcoming", async () => {
    const fetcher = vi.fn().mockResolvedValue(response());
    vi.stubGlobal("fetch", fetcher);
    render(<InterviewsPageClient initialTab="recent" embedded />);
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    expect(fetcher.mock.calls[0][0]).toContain("tab=recent");
  });

  it("aborts pending work on unmount", () => {
    const fetcher = vi.fn<(url: string, options: RequestInit) => Promise<Response>>(() => new Promise(() => {}));
    vi.stubGlobal("fetch", fetcher);
    const view = render(<InterviewsPageClient embedded />);
    view.unmount();
    expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);
  });
});
