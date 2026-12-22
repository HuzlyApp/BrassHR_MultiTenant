// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ search: "", params: new URLSearchParams(), headers: vi.fn(async () => ({ Authorization: "Bearer test" })), session: { applicant: { id: "person", tenantId: "tenant-a", name: "Test" } } }));
vi.mock("next/navigation", () => ({ useSearchParams: () => { if (state.params.toString() !== state.search) state.params = new URLSearchParams(state.search); return state.params; }, useRouter: () => ({ replace: (url: string) => { state.search = url.replace(/^\?/, ""); } }) }));
vi.mock("@/app/application/components/applicant-portal/ApplicantPortalProvider", () => ({ useApplicantPortal: () => ({ session: state.session, sessionReady: true, authHeaders: state.headers }) }));
vi.mock("@/app/application/components/applicant-portal/ApplicantPortalTabs", () => ({ ApplicantPortalTabs: ({ onChange }: { onChange: (tab: string) => void }) => <div><button onClick={() => onChange("notes")}>Notes</button><button onClick={() => onChange("timesheets")}>Timesheets</button></div> }));
vi.mock("@/app/application/components/applicant-portal/ApplicantScheduleTab", () => ({ ApplicantScheduleTab: () => <div>Attendance panel</div> }));
vi.mock("@/app/application/components/applicant-portal/ApplicantNotesTab", () => ({ ApplicantNotesTab: () => <div>Notes panel</div> }));
vi.mock("@/app/application/components/applicant-portal/ApplicantTimesheetsTab", () => ({ ApplicantTimesheetsTab: () => <div>Timesheets panel</div> }));
vi.mock("@/app/application/components/applicant-portal/WorkerScheduleCalendarView", () => ({ WorkerScheduleCalendarView: () => <div>Calendar panel</div> }));
import Page from "./page";
beforeEach(() => { state.search=""; vi.stubGlobal("scrollTo", vi.fn()); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const mockFetch = () => { const mock=vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }); vi.stubGlobal("fetch",mock); return mock; };
describe("applicant schedule tab dependencies", () => {
  it("loads only notes on a direct Notes URL", async () => {
    state.search="tab=notes"; const fetcher=mockFetch(); render(<Page />);
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    expect(fetcher.mock.calls[0][0]).toBe("/api/applicant-portal/notes");
  });
  it("loads only attendance for Timesheets", async () => {
    state.search="tab=timesheets"; const fetcher=mockFetch(); render(<Page />);
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    expect(fetcher.mock.calls[0][0]).toBe("/api/applicant-portal/attendance");
  });
  it("does not load parent datasets for the independent calendar", async () => {
    state.search="view=calendar"; const fetcher=mockFetch(); render(<Page />);
    await waitFor(() => expect(screen.getByText("Calendar panel")).toBeInTheDocument());
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("aborts obsolete Notes work when Timesheets is selected", async () => {
    state.search="tab=notes"; const fetcher=mockFetch(); render(<Page />);
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Timesheets" }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);
    expect(fetcher.mock.calls[1][0]).toBe("/api/applicant-portal/attendance");
  });
});
