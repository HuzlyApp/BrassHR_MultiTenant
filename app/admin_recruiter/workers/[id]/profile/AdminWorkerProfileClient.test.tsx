// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
const mocks = vi.hoisted(() => ({ params: new URLSearchParams(), detail: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => mocks.params }));
vi.mock("@/lib/admin/staff-detail-fetch-cache", () => ({ fetchStaffDetailJson: mocks.detail, workerProfileApiUrl: (id: string) => `/api/admin/worker-profile?workerId=${id}` }));
vi.mock("@/app/admin_recruiter/candidates/[workerId]/hire-journey/HireJourneyClient", () => ({ default: () => null }));
vi.mock("@/app/admin_recruiter/components/AddWorkerSkillModal", () => ({ default: () => null }));
vi.mock("@/app/admin_recruiter/components/CandidateCommunicationDialog", () => ({ default: () => null }));
vi.mock("./WorkerProfileFilesPanel", () => ({ WorkerProfileFilesPanel: () => null }));
vi.mock("./WorkerProfileSkillAssessmentPanel", () => ({ WorkerProfileSkillAssessmentPanel: () => null }));
import { AdminWorkerProfileClient } from "./AdminWorkerProfileClient";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); mocks.params.delete("tab"); });
function setup() {
  mocks.detail.mockImplementation(async (url: string) => ({ ok: true, payload: url.includes("employment-workers") ? {
    workers: [{ assignment_start_date: "04/07/2027", assignment_end_date: "10/06/2027", pay_rate: "$58-$60/hr", bill_rate: "$80/hr", facilities: ["Clinic A"] }],
  } : url.includes("worker-account-overview") ? {
    profile: { profileCompletionPercent: 43 },
    workSummary: { totalShifts: 4 },
    scheduledShifts: [{ id: "shift-a", title: "Nurse shift", workDate: "2026-11-20", startTime: "08:00", endTime: "17:00" }],
  } : {
    worker: { id: "candidate-a", first_name: "Ana", last_name: "Cruz", status: "active", status_label: "Active", hourly_rate: "58" },
    onboardingCompletion: { completedSteps: 13, totalSteps: 25, percent: 52 },
  } }));
  render(<AdminWorkerProfileClient workerId="candidate-a" />);
}
describe("worker profile employment details", () => {
  it("renders the core profile while optional reads are still pending", async () => {
    mocks.detail.mockImplementation(async (url: string) => {
      if (url.includes("worker-account-overview") || url.includes("employment-workers")) return new Promise(() => {});
      return { ok: true, payload: { worker: { id: "candidate-a", first_name: "Ana", last_name: "Cruz", status: "active" } } };
    });
    render(<AdminWorkerProfileClient workerId="candidate-a" />);
    expect(await screen.findByRole("heading", { name: "Ana Cruz" })).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Loading worker profile" })).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Loading worker summary" })).toBeInTheDocument();
  });
  it("surfaces a timed-out overview instead of waiting indefinitely on the profile spinner", async () => {
    mocks.detail.mockImplementation(async (url: string) => {
      if (url.includes("worker-account-overview")) throw new Error("This request took too long. Please try again.");
      return {ok: true, payload: url.includes("employment-workers") ? {workers: []} : {worker: {id: "candidate-a"}}};
    });
    render(<AdminWorkerProfileClient workerId="candidate-a" />);
    expect(await screen.findByText("This request took too long. Please try again.")).toBeInTheDocument();
    expect(screen.queryByRole("status", {name: "Loading worker profile"})).not.toBeInTheDocument();
  });
  it("shows an immediate accessible skeleton while profile reads are pending", () => {
    mocks.detail.mockImplementationOnce(() => new Promise(() => {}));
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    render(<AdminWorkerProfileClient workerId="candidate-a" />);
    expect(screen.getByRole("status", { name: "Loading worker profile" })).toHaveAttribute("aria-busy", "true");
  });
  it("shows the same assignment dates, rates, and workplace as the directory projection", async () => {
    setup();
    expect(await screen.findByText("04/07/2027")).toBeInTheDocument();
    expect(screen.getByText("10/06/2027")).toBeInTheDocument();
    expect(screen.getByText("$58 · Hourly")).toBeInTheDocument();
    expect(screen.queryByText("$58-$60/hr")).not.toBeInTheDocument();
    expect(screen.getByText("$80/hr")).toBeInTheDocument();
    expect(screen.getByText("Clinic A")).toBeInTheDocument();
  });
  it("shows scheduled shifts in work history", async () => {
    mocks.params.set("tab", "work_history"); setup();
    expect(await screen.findByText("Scheduled shifts")).toBeInTheDocument();
    expect(screen.getByText("Nurse shift")).toBeInTheDocument();
  });
  it("always shows the Skill Assessment tab even when the worker has no assessments (BUG-067)", async () => {
    setup();
    expect(await screen.findByRole("link", { name: "Skill Assessment" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Skill Assessment" })).toHaveAttribute(
      "href",
      "/admin_recruiter/workers/candidate-a/profile?tab=skill_assessment"
    );
  });

  it("cross-labels onboarding workflow % vs profile details % (BUG-369)", async () => {
    setup();
    expect(
      await screen.findByText("Workflow progress: 52% complete (13 of 25 steps)")
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Separate from Profile Details Completion \(43% on the worker portal\)/i)
    ).toBeInTheDocument();
    expect(screen.getByText("Profile Details Completion: 43%")).toBeInTheDocument();
  });
});
