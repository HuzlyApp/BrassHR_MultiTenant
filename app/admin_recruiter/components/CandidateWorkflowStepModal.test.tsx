// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import CandidateWorkflowStepModal from "./CandidateWorkflowStepModal";
import type { WorkflowStepInspection } from "@/lib/onboarding/candidate-workflow-step-inspection";
import { defaultTenantBranding } from "@/lib/tenant/tenant-branding";
vi.mock("@/app/components/tenant/TenantBrandingContext", () => ({ useTenantBranding: () => defaultTenantBranding() }));
vi.mock("./hire-stage/HireJourneyTheme", () => ({ useHireJourneyTheme: () => null }));
vi.mock("./StageContextNotesSection", () => ({ StageContextNotesSection: () => null }));
const inspection = {
  ok: true, kind: "generic", phase: "pre_hire", documents: [], references: [],
  step: { id: "step-a", title: "Candidate task", stepType: "custom", stepKey: "custom", required: true, displayStatus: "not_started", status: "pending" },
  staffAction: { allowed: false, actions: [], variant: "default" },
  candidateReview: { canComplete: true, canVerify: false, verified: false },
} as unknown as WorkflowStepInspection;
describe("workflow completion busy feedback", () => {
  it("BUG-444 shows staff completion provenance instead of claiming a candidate submission", () => {
    const completed = {...inspection, kind:"form", completedOnBehalf:true, completedBy:"Carl (Admin)",
      step:{...inspection.step,status:"completed",displayStatus:"completed"},
      candidateReview:{canComplete:false,canVerify:false,verified:true},
      emptyState:"Completed by a recruiter on the candidate's behalf. No document was required.",
    } as unknown as WorkflowStepInspection;
    render(<CandidateWorkflowStepModal open onOpenChange={vi.fn()} inspection={completed} workerId="worker-a" />);
    expect(screen.getByText("Completed by a recruiter on the candidate's behalf.")).toBeInTheDocument();
    expect(screen.queryByText("Submitted by the candidate and verified by a recruiter.")).not.toBeInTheDocument();
    expect(screen.queryByText("Completed through candidate confirmation. No document was required.")).not.toBeInTheDocument();
  });
  it("distinguishes a stored signed agreement from pending recruiter review", () => {
    const signedInspection = {...inspection, kind: "agreement", step: {...inspection.step, displayStatus: "submitted"}, agreement: {isSigned: true, signatureStatus: "Signed", firmaStatus: "signed", templateName: "Candidate agreement", documentName: "Signed agreement", previewUrl: "https://example.com/signed", downloadUrl: "https://example.com/signed", signedAt: "2026-11-20T10:00:00Z", sentAt: null, viewedAt: null}, candidateReview: {canVerify: true, verified: false, canComplete: false}} as unknown as WorkflowStepInspection;
    render(<CandidateWorkflowStepModal open onOpenChange={vi.fn()} inspection={signedInspection} workerId="worker-a" />);
    expect(screen.getAllByText("Signed · awaiting review").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", {name: "Preview"})).toHaveAttribute("href", "/api/onboarding/firma-sign/download?workerId=worker-a&stepId=step-a&redirect=true");
  });
  it("shows conditional offer fields without a start date and sends the offer", () => {
    const fetch = vi.fn(() => new Promise(() => {})); vi.stubGlobal("fetch", fetch);
    const conditionalInspection = {
      ...inspection,
      kind: "agreement",
      candidateEmail: "candidate@example.test",
      candidateReview: { canComplete: true, canVerify: false, verified: false },
      step: { ...inspection.step, title: "Conditional Offer", stepType: "conditional-offer", stepKey: "conditional-offer", displayStatus: "not_started" },
      conditionalOffer: {
        sentAt: null,
        needsPayRate: false,
        previousStep: { ready: true, title: "Authorization", optional: true },
        details: {
          position: "RN",
          jobNumber: "100",
          client: "Clinic",
          location: "Austin",
          employmentType: "W-2",
          schedule: "Days",
          compensation: "$40.00 / hour",
          startDate: null,
        },
      },
      agreement: { isSigned: false, signatureStatus: "Not started", documentName: "Conditional Offer", signerIdentity: "Joshua Hayes", sentAt: null, viewedAt: null, signedAt: null },
    } as unknown as WorkflowStepInspection;
    render(<CandidateWorkflowStepModal open onOpenChange={vi.fn()} inspection={conditionalInspection} workerId="worker-a" />);
    expect(screen.queryByText("Compensation")).not.toBeInTheDocument();
    expect(screen.queryByText("$40.00 / hour")).not.toBeInTheDocument();
    expect(screen.queryByText("Start date")).not.toBeInTheDocument();
    expect(screen.getByText("Not started")).toBeInTheDocument();
    expect(screen.getByLabelText("Agreed pay rate ($/hr) (optional)")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("Agreed pay rate ($/hr) (optional)"), { target: { value: "40.00" } });
    window.confirm = vi.fn(() => true);
    fireEvent.click(screen.getByRole("button", { name: "Send Offer", exact: true }));
    expect(window.confirm).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/workflow-steps/step-a"), expect.objectContaining({ method: "POST", body: expect.stringContaining('"agreedPayRate":"40.00"') }));
  });
  it("sends a conditional offer without a pay rate", () => {
    const fetch = vi.fn(() => new Promise(() => {})); vi.stubGlobal("fetch", fetch);
    const conditionalInspection = {
      ...inspection,
      kind: "agreement",
      candidateEmail: "candidate@example.test",
      candidateReview: { canComplete: true, canVerify: false, verified: false },
      step: { ...inspection.step, title: "Conditional Offer", stepType: "conditional-offer", stepKey: "conditional-offer", displayStatus: "not_started" },
      conditionalOffer: {
        sentAt: null,
        needsPayRate: false,
        previousStep: { ready: true, title: "Authorization", optional: true },
        details: {
          position: "RN",
          jobNumber: "100",
          client: "Clinic",
          location: "Austin",
          employmentType: "W-2",
          schedule: "Days",
          compensation: "$40.00 / hour",
          startDate: null,
        },
      },
    } as unknown as WorkflowStepInspection;
    render(<CandidateWorkflowStepModal open onOpenChange={vi.fn()} inspection={conditionalInspection} workerId="worker-a" />);
    fireEvent.click(screen.getByRole("button", { name: "Send Offer", exact: true }));
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/workflow-steps/step-a"), expect.objectContaining({ method: "POST", body: expect.stringContaining('"agreedPayRate":""') }));
  });
  it("sends an offer only after the explicit Send Offer confirmation", () => {
    const fetch = vi.fn(() => new Promise(() => {})); vi.stubGlobal("fetch", fetch);
    const offerInspection = { ...inspection, kind: "offer", candidateEmail: "candidate@example.test", candidateReview: null, offer: { details: null, decision: null } } as unknown as WorkflowStepInspection;
    render(<CandidateWorkflowStepModal open onOpenChange={vi.fn()} inspection={offerInspection} workerId="worker-a" />);
    expect(fetch).not.toHaveBeenCalled();
    window.confirm = vi.fn(() => true);
    fireEvent.click(screen.getByRole("button", { name: "Send Offer", exact: true }));
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/workflow-steps/step-a"), expect.objectContaining({ method: "POST", body: expect.stringContaining('"action":"send_email"') }));
    expect(screen.getByRole("button", { name: "Sending…" })).toBeDisabled();
  });
  it("shows Saving while completing a step, without displaying Sending on the email button", () => {
    const fetch = vi.fn(() => new Promise(() => {})); vi.stubGlobal("fetch", fetch);
    render(<CandidateWorkflowStepModal open onOpenChange={vi.fn()} inspection={inspection} workerId="worker-a" />);
    fireEvent.click(screen.getByRole("button", { name: "Mark as complete" }));
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    expect(screen.queryByText("Sending…")).toBeNull();
    const completeCall = fetch.mock.calls.find((call) =>
      String(call[1]?.body ?? "").includes('"action":"complete"')
    );
    expect(completeCall).toBeTruthy();
    expect(String(completeCall?.[1]?.body ?? "")).toContain('"notifyCandidate":true');
  });
  it("provides preview and download actions for an uploaded document", () => {
    const documentInspection = { ...inspection, kind: "upload", documents: [{ id: "doc-a", documentName: "Nursing license", originalFileName: "license.pdf", documentType: "application/pdf", fileSize: 1200, uploadedAt: null, uploadedBy: null, verificationStatus: "uploaded", previewUrl: "https://example.com/preview-license", downloadUrl: "https://example.com/download-license", fileUnavailable: false, approvedOrRejectedAt: null, reviewedBy: null, reviewNotes: null }] } as WorkflowStepInspection;
    render(<CandidateWorkflowStepModal open onOpenChange={vi.fn()} inspection={documentInspection} workerId="worker-a" />);
    expect(screen.getByRole("link", { name: "Preview", exact: true })).toHaveAttribute("href", "https://example.com/preview-license");
    expect(screen.getByRole("link", { name: "Download", exact: true })).toHaveAttribute("href", "https://example.com/download-license");
  });

  it("recovers from a stalled step completion request instead of staying stuck on Saving (BUG-443)", async () => {
    vi.useFakeTimers();
    try {
      const fetch = vi.fn((_url: unknown, init?: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      });
      vi.stubGlobal("fetch", fetch);
      render(<CandidateWorkflowStepModal open onOpenChange={vi.fn()} inspection={inspection} workerId="worker-a" />);
      fireEvent.click(screen.getByRole("button", { name: "Mark as complete" }));
      expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(18_500);
      });
      await act(async () => {
        await Promise.resolve();
      });
      vi.useRealTimers();
      expect(screen.getByText(/Saving took too long and timed out/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Mark as complete" })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });
});

const interviewInspection = {
  ...inspection,
  step: { ...inspection.step, title: "Interview", stepType: "interview", stepKey: "interview", interview: { count: 0, latest: null } },
  staffAction: { allowed: true, actions: ["complete", "reject"], variant: "interview" },
  candidateReview: null,
  interviews: [],
  emptyState: "Use Schedule Interview to book one with the candidate.",
} as WorkflowStepInspection;

describe("phone interview", () => {
  it("completes an unscheduled interview through the existing review endpoint", async () => {
    const onStepUpdated = vi.fn();
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
    vi.stubGlobal("fetch", fetch);
    render(<CandidateWorkflowStepModal open onOpenChange={vi.fn()} inspection={interviewInspection} workerId="worker-a" phoneCall={{ phone: "+1 (555) 123-4567", initiallyOpen: true }} onStepUpdated={onStepUpdated} />);

    expect(screen.getByRole("link", { name: "+1 (555) 123-4567" })).toHaveAttribute("href", "tel:+15551234567");
    expect(screen.queryByText(interviewInspection.emptyState!)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Interview Completed" }));

    // Nothing was scheduled, so the confirm dialog asks for a summary of the call first.
    const confirm = within(await screen.findByRole("dialog", { name: "Mark interview as completed?" }));
    const submit = confirm.getByRole("button", { name: "Interview Completed" });
    expect(submit).toBeDisabled();
    fireEvent.change(confirm.getByRole("textbox"), { target: { value: "Spoke by phone, strong fit." } });
    fireEvent.click(submit);

    await waitFor(() => expect(onStepUpdated).toHaveBeenCalledOnce());
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith("/api/admin/candidates/worker-a/workflow-steps/step-a", expect.objectContaining({ method: "POST", body: expect.stringContaining('"action":"complete"') }));
  });

  it("allows recording a call when the candidate has no saved phone number", () => {
    render(<CandidateWorkflowStepModal open onOpenChange={vi.fn()} inspection={interviewInspection} workerId="worker-a" phoneCall={{ phone: null, initiallyOpen: true }} />);
    expect(screen.getByText("No phone number is available for this candidate.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Interview Completed" })).toBeEnabled();
  });

  it("opens the confirm dialog straight away for a hire journey row action", async () => {
    render(<CandidateWorkflowStepModal open onOpenChange={vi.fn()} inspection={interviewInspection} workerId="worker-a" initialInterviewAction="complete" />);
    expect(await screen.findByRole("dialog", { name: "Mark interview as completed?" })).toBeInTheDocument();
  });

  it("ignores a Not Required row action the step doesn't allow", () => {
    render(<CandidateWorkflowStepModal open onOpenChange={vi.fn()} inspection={interviewInspection} workerId="worker-a" initialInterviewAction="not_required" />);
    expect(screen.queryByRole("dialog", { name: "Mark follow-up interview as not required?" })).toBeNull();
  });
});

it("BUG-566 shows evidence fields when staff can complete a candidate-owned compliance step", async () => {
 const fetcher = vi.fn(() => new Promise<Response>(() => {}));vi.stubGlobal("fetch", fetcher);
 const check = {...inspection, step: {...inspection.step, title: "Background check", stepType: "background-check"}, checkResult: {kind: "compliance",typeLabel: "Background check",status: "not_started",statusLabel: "Not Started",tone: "neutral",vendorName: null,externalRef: null,resultSummary: null,notes: null,completedAt: null,completedByName: null,updatedAt: null,facilityName: null}, staffAction: {allowed: false,actions: [],variant: "default"}, candidateReview: {canComplete: true,canVerify: false,verified: false}} as unknown as WorkflowStepInspection;
 render(<CandidateWorkflowStepModal open onOpenChange={vi.fn()} inspection={check} workerId="worker-a" />);
 expect(screen.getByLabelText(/Vendor/)).toBeVisible();expect(screen.getByRole("combobox",{name: /Result/})).toBeVisible();
 fireEvent.change(screen.getByLabelText(/Vendor/),{target: {value: "QA evidence provider"}});
 fireEvent.change(screen.getByRole("combobox",{name: /Result/}),{target: {value: "passed"}});
 fireEvent.click(screen.getByRole("button", {name: "Mark as complete",exact: true}));
 expect(fetcher).toHaveBeenCalledWith(expect.stringContaining("/workflow-steps/step-a"),expect.objectContaining({method: "POST",body: expect.stringContaining('"vendorName":"QA evidence provider"')}));
});
it("BUG-566 keeps compliance evidence read-only when staff has no completion action", () => {
 const check = {...inspection,step: {...inspection.step,title: "Background check",stepType: "background-check"},candidateReview: {canComplete: false,canVerify: false,verified: false}} as unknown as WorkflowStepInspection;
 render(<CandidateWorkflowStepModal open onOpenChange={vi.fn()} inspection={check} workerId="worker-a" />);
 expect(screen.queryByRole("textbox",{name: /Vendor/})).toBeNull();
});
