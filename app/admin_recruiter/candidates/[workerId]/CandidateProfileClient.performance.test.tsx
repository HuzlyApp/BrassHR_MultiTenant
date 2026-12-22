// @vitest-environment happy-dom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ params: new URLSearchParams(), load: vi.fn(), invalidate: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }), useSearchParams: () => state.params }));
vi.mock("@/lib/admin/hooks/use-staff-module-access", () => ({ useSeededTenantEdition: () => "staffing" }));
vi.mock("@/lib/admin/staff-detail-fetch-cache", () => ({ fetchStaffDetailJson: state.load,
  candidateProfileApiUrl: (id: string, view?: string) => `/profile/${id}${view ? `?view=${view}` : ""}`, invalidateStaffDetailCache: state.invalidate }));
vi.mock("./CandidateProfileDocumentsTab", () => ({ CandidateProfileDocumentsTab: ({ onReload }: { onReload: () => Promise<void> }) => <button onClick={() => void onReload()}>Complete document mutation</button> }));
vi.mock("@/app/admin_recruiter/jobs/JobsBreadcrumb", () => ({ CandidatesBreadcrumb: () => null, JobsBreadcrumb: () => null, jobCandidatesHrefForJob: () => "/jobs" }));
vi.mock("recharts", () => ({ Cell: () => null, Pie: () => null, PieChart: () => null, ResponsiveContainer: () => null, Tooltip: () => null }));
import { CandidateProfileClient } from "./CandidateProfileClient";
const response = (name = "Ana Cruz") => ({ ok: true, status: 200, payload: {
  candidate: { id: "candidate-a", name, statusLabel: "New", isActiveApplicant: true },
  stats: { totalApplications: 0, w2Applications: 0, contractor1099Applications: 0, overallStatus: "New" },
  match: null, applications: [], resumes: [], documents: [], activity: [], workTypeSummary: [], statusSummary: [],
} });
beforeEach(() => { state.params = new URLSearchParams(); state.invalidate.mockReset(); state.load.mockReset().mockResolvedValue(response()); });
describe("candidate tab request isolation", () => {
  it("invalidates every profile projection after a document mutation", async () => {
    state.params.set("tab", "documents");
    render(<CandidateProfileClient workerId="candidate-a" />);
    fireEvent.click(await screen.findByRole("button", { name: "Complete document mutation" }));
    await waitFor(() => expect(state.load).toHaveBeenCalledTimes(2));
    expect(state.invalidate).toHaveBeenCalledWith("/profile/candidate-a");
    expect(state.invalidate.mock.invocationCallOrder[0]).toBeLessThan(state.load.mock.invocationCallOrder[1]);
  });
  it("updates client tab history while preserving tenant and navigation context", async () => {
    state.params = new URLSearchParams("tenant=tenant-a&from=applications&jobId=job-a");
    const replace = vi.spyOn(window.history, "replaceState");
    try {
      render(<CandidateProfileClient workerId="candidate-a" />);
      await screen.findByRole("heading", { name: "Ana Cruz" });
      fireEvent.click(screen.getByRole("button", { name: "Documents", exact: true }));
      expect(replace).toHaveBeenCalledWith(null, "", "?tenant=tenant-a&from=applications&jobId=job-a&tab=documents");
    } finally { replace.mockRestore(); }
  });
  it("requests only the direct Documents projection", async () => {
    state.params.set("tab", "documents");
    render(<CandidateProfileClient workerId="candidate-a" />);
    expect(await screen.findByRole("heading", { name: "Ana Cruz" })).toBeInTheDocument();
    expect(state.load.mock.calls.map(call => call[0])).toEqual(["/profile/candidate-a?view=documents"]);
  });
  it("keeps navigation visible while a newly selected tab loads", async () => {
    const view = render(<CandidateProfileClient workerId="candidate-a" />);
    await screen.findByRole("heading", { name: "Ana Cruz" });
    state.load.mockImplementationOnce(() => new Promise(() => {}));
    state.params = new URLSearchParams("tab=documents");
    view.rerender(<CandidateProfileClient workerId="candidate-a" />);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Loading selected tab"));
    expect(screen.getByRole("navigation", { name: "Candidate profile tabs" })).toBeInTheDocument();
  });
  it("ignores an obsolete tab result even if transport cannot be aborted", async () => {
    let resolveFirst!: (value: ReturnType<typeof response>) => void;
    state.load.mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }))
      .mockResolvedValueOnce(response("Current candidate"));
    const view = render(<CandidateProfileClient workerId="candidate-a" />);
    state.params = new URLSearchParams("tab=documents");
    view.rerender(<CandidateProfileClient workerId="candidate-a" />);
    await screen.findByRole("heading", { name: "Current candidate" });
    await act(async () => resolveFirst(response("Obsolete candidate")));
    expect(screen.queryByRole("heading", { name: "Obsolete candidate" })).not.toBeInTheDocument();
  });
});
