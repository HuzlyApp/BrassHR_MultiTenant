// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { dispatchCandidatePipelineRefresh } from "@/lib/admin/candidate-pipeline-events";
const workerId = "11111111-1111-4111-8111-111111111111";
const mocks = vi.hoisted(() => ({ load: vi.fn(), invalidate: vi.fn(), pathname: "/admin_recruiter/new/profile/11111111-1111-4111-8111-111111111111" }));
vi.mock("next/navigation", () => ({ usePathname: () => mocks.pathname }));
vi.mock("@/lib/admin/staff-detail-fetch-cache", () => ({ fetchStaffDetailJson: mocks.load, invalidateStaffDetailCache: mocks.invalidate, workerProfileApiUrl: (id: string) => `/api/admin/worker-profile?workerId=${id}` }));
vi.mock("./DetailedCandidateHeader", () => ({ default: ({ statusLabel, phone, progressUpcoming, jobId }: { statusLabel: string; phone: string; progressUpcoming: number; jobId: string }) => <div>{statusLabel}<span>{phone}</span><span data-testid="upcoming">{progressUpcoming}</span><span data-testid="job-id">{jobId}</span></div> }));
vi.mock("./DetailedTabs", () => ({ default: () => null }));
vi.mock("./CandidateCommunicationDialog", () => ({ default: () => null }));
import CandidateDetailChrome, { useCandidateDetailChrome } from "./CandidateDetailChrome";
afterEach(cleanup);
describe("persistent candidate header", () => {
  it("refreshes the persistent phone after the profile editor reloads saved data", async () => {
    function Editor() {
      const chrome = useCandidateDetailChrome();
      return <button onClick={chrome?.refresh}>Saved profile</button>;
    }
    mocks.load.mockResolvedValueOnce({ ok: true, payload: { worker: { phone: "5125550114" } } });
    render(<CandidateDetailChrome><Editor /></CandidateDetailChrome>);
    await screen.findByText("(512) 555-0114");
    mocks.load.mockResolvedValueOnce({ ok: true, payload: { worker: { phone: "5125550115" } } });
    act(() => screen.getByRole("button", { name: "Saved profile" }).click());
    await screen.findByText("(512) 555-0115");
  });
  it("shows a saved status immediately while the background refresh is pending", async () => {
    mocks.load.mockResolvedValueOnce({ ok: true, payload: { worker: { first_name: "Ana", status_label: "In Process" } } });
    render(<CandidateDetailChrome>Profile</CandidateDetailChrome>);
    await screen.findByText("In Process");
    mocks.load.mockImplementationOnce(() => new Promise(() => {}));
    act(() => dispatchCandidatePipelineRefresh(workerId, { statusName: "Follow Up", statusId: "follow" }));
    expect(screen.getByText("Follow Up")).toBeInTheDocument();
  });
  it("does not expose the database UUID when there is no display job identifier", async () => {
    mocks.load.mockResolvedValueOnce({ ok: true, payload: { worker: { first_name: "QA" }, job_requisition_id: "11111111-1111-4111-8111-111111111111" } });
    render(<CandidateDetailChrome>Profile</CandidateDetailChrome>);
    await waitFor(() => expect(mocks.load).toHaveBeenCalled());
    expect(screen.getByTestId("job-id")).toBeEmptyDOMElement();
  });
  it("counts the same 25 pre-hire steps on Profile and Pre-hire instead of mixing in 19 post-hire steps", async () => {
    mocks.load.mockResolvedValueOnce({ ok: true, payload: { worker: { first_name: "QA" }, onboardingSteps: [
      ...Array.from({ length: 25 }, (_, i) => ({ id: `pre-${i}`, phase: "pre_hire", state: "pending" })),
      ...Array.from({ length: 19 }, (_, i) => ({ id: `post-${i}`, phase: "post_hire", state: "pending" })),
    ] } });
    const view = render(<CandidateDetailChrome>Profile</CandidateDetailChrome>);
    await waitFor(() => expect(screen.getByTestId("upcoming")).toHaveTextContent("25"));
    mocks.pathname = `/admin_recruiter/new/pre-hire/${workerId}`;
    view.rerender(<CandidateDetailChrome>Pre-hire</CandidateDetailChrome>);
    expect(screen.getByTestId("upcoming")).toHaveTextContent("25");
    mocks.pathname = `/admin_recruiter/new/post-hire/${workerId}`;
    view.rerender(<CandidateDetailChrome>Post-hire</CandidateDetailChrome>);
    expect(screen.getByTestId("upcoming")).toHaveTextContent("19");
    mocks.pathname = `/admin_recruiter/new/profile/${workerId}`;
  });

  it("refreshes status and formatted phone after a candidate mutation event", async () => {
    mocks.load.mockResolvedValueOnce({ ok: true, payload: { worker: { first_name: "Ana", status_label: "In Process", phone: "9195550100" } } });
    render(<CandidateDetailChrome>Profile</CandidateDetailChrome>);
    await screen.findByText("In Process");
    mocks.load.mockResolvedValueOnce({ ok: true, payload: { worker: { first_name: "Ana", status_label: "Closed Application", phone: "9195550199" } } });
    act(() => dispatchCandidatePipelineRefresh(workerId));
    await screen.findByText("Closed Application");
    expect(screen.getByText("(919) 555-0199")).toBeInTheDocument();
    await waitFor(() => expect(mocks.load).toHaveBeenLastCalledWith(`/api/admin/worker-profile?workerId=${workerId}`, { bust: true }));
  });

  it("loads full profile status and progress on the Resume tab instead of view=header", async () => {
    mocks.pathname = `/admin_recruiter/new/profile/resume/${workerId}`;
    mocks.load.mockResolvedValueOnce({
      ok: true,
      payload: {
        worker: { first_name: "Ana", status_label: "Process Application" },
        onboardingSteps: [{ id: "s1", phase: "pre_hire", state: "pending" }],
      },
    });
    render(<CandidateDetailChrome>Resume body</CandidateDetailChrome>);
    await screen.findByText("Process Application");
    expect(screen.getByTestId("upcoming")).toHaveTextContent("1");
    expect(mocks.load).toHaveBeenCalledWith(`/api/admin/worker-profile?workerId=${workerId}`, undefined);
    mocks.pathname = `/admin_recruiter/new/profile/${workerId}`;
  });
});

describe("unavailable candidate", () => {
  it.each([403,404])("hides the profile and actions for a %s response", async (status) => {
    mocks.load.mockResolvedValueOnce({ok:false,status,payload:{error:"unavailable"}});
    render(<CandidateDetailChrome><button>Download private document</button></CandidateDetailChrome>);
    await screen.findByRole("heading", { name: "Candidate not found" });
    expect(screen.queryByText("Download private document")).not.toBeInTheDocument();
    expect(screen.queryByTestId("job-id")).not.toBeInTheDocument();
  });
});

it("does not mount candidate actions while record access is unresolved", () => {
  mocks.load.mockImplementationOnce(() => new Promise(() => {}));
  render(<CandidateDetailChrome><button>Download private document</button></CandidateDetailChrome>);
  expect(screen.getByRole("status")).toHaveTextContent("Loading candidate");
  expect(screen.queryByText("Download private document")).not.toBeInTheDocument();
});

it("uses the shared missing-record screen for an unavailable candidate", async () => {
  mocks.load.mockResolvedValueOnce({ ok: false, payload: { error: "Candidate not found" } });
  render(<CandidateDetailChrome>Private profile content</CandidateDetailChrome>);
  expect(await screen.findByRole("heading", { name: "Candidate not found" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Back to Applicants" })).toHaveAttribute("href", "/admin_recruiter/applications");
  expect(screen.queryByText("Private profile content")).not.toBeInTheDocument();
});
