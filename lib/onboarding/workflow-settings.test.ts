import { describe, expect, it } from "vitest";
import {
  COMPLETION_OWNER_OPTIONS,
  isApplicantCompletionOwner,
  resolveCompletionOwner,
  getWorkflowSettings,
  isWorkerVisibleStep,
} from "@/lib/onboarding/workflow-settings";
import { isStaffOwnedAssignedRecord } from "./assigned-workflow-steps";
import { canReviewUnlinkedRecord, resolveStaffStepEligibility } from "./staff-workflow-step-review";
import type { TenantOnboardingStep } from "./types";

describe("resolveCompletionOwner", () => {
  it.each(["i9-section-1", "i9-right-to-work-verification", "offer-acceptance", "offer-accepted"])("keeps legacy recruiter-owned %s on the candidate path", libraryId => {
    const step = { id: "candidate-step", step_key: libraryId, title: libraryId.startsWith("offer") ? "Offer Acceptance" : "I-9 Section 1", step_type: "custom_question", is_enabled: true,
      is_required: true, metadata: { workflow_step_id: libraryId, workflow_settings: {
        completionOwner: "recruiter_or_hr", clientPerforms: false, phase: "pre_hire",
      } } } as TenantOnboardingStep;
    expect(resolveCompletionOwner("recruiter_or_hr", libraryId)).toBe("applicant");
    expect(getWorkflowSettings(step)).toMatchObject({ completionOwner: "applicant", clientPerforms: true });
    expect(isWorkerVisibleStep(step)).toBe(true);
    expect(isStaffOwnedAssignedRecord({ step_type: libraryId, settings: { completionOwner: "recruiter_or_hr" } })).toBe(false);
    expect(canReviewUnlinkedRecord({ stepType: libraryId, settings: { completionOwner: "recruiter_or_hr" } })).toBe(false);
    expect(resolveStaffStepEligibility(step, "pending")).toMatchObject({ allowed: false, ownerLabel: "Candidate" });
  });

  it("retains recruiter ownership for I-9 Section 2", () => {
    expect(resolveCompletionOwner("recruiter_or_hr", "i9-section-2")).toBe("recruiter_or_hr");
    expect(canReviewUnlinkedRecord({ stepType: "i9-section-2", settings: { completionOwner: "recruiter_or_hr" } })).toBe(true);
  });
  it("offers only Candidate and Recruiter", () => {
    expect(COMPLETION_OWNER_OPTIONS.map((option) => option.label)).toEqual(["Candidate", "Recruiter"]);
  });

  it.each(["applicant", "worker", "contractor", "applicant_or_hr", "", null, undefined, " Applicant "])(
    "maps %s to Candidate",
    (owner) => {
      expect(resolveCompletionOwner(owner, "tax-forms")).toBe("applicant");
    }
  );

  it.each([
    "recruiter_or_hr",
    "hr",
    "hr_admin",
    "hr_or_payroll",
    "manager",
    "manager_or_facility",
    "operations",
    "recruiter_or_operations",
    "system",
    "authorized_internal",
  ])("maps %s to Recruiter", (owner) => {
    expect(resolveCompletionOwner(owner, "custom-step")).toBe("recruiter_or_hr");
  });

  it("keeps steps that are always staff work on Recruiter", () => {
    expect(resolveCompletionOwner("applicant", "recruiter-screening")).toBe("recruiter_or_hr");
    expect(resolveCompletionOwner("applicant", "reference-verification")).toBe("recruiter_or_hr");
    expect(resolveCompletionOwner("applicant", "manual-task-hr-action")).toBe("recruiter_or_hr");
    expect(resolveCompletionOwner("applicant", "interview-qualification")).toBe("recruiter_or_hr");
    expect(resolveCompletionOwner("applicant", "follow-up-interview")).toBe("recruiter_or_hr");
    expect(resolveCompletionOwner("applicant", "internal-select")).toBe("recruiter_or_hr");
    expect(resolveCompletionOwner("applicant", "submit-to-msp")).toBe("recruiter_or_hr");
    expect(resolveCompletionOwner("applicant", "submit-to-client")).toBe("recruiter_or_hr");
    expect(resolveCompletionOwner("applicant", "manager-facility-approval")).toBe("recruiter_or_hr");
    expect(resolveCompletionOwner("applicant", "manager-approval")).toBe("recruiter_or_hr");
    expect(resolveCompletionOwner("applicant", "release-to-client")).toBe("recruiter_or_hr");
    expect(resolveCompletionOwner("applicant", "offer-prep")).toBe("recruiter_or_hr");
  });

  it("leaves the applicant's review step on Candidate", () => {
    expect(resolveCompletionOwner("applicant", "completion-milestone")).toBe("applicant");
  });

  it("keeps Direct Deposit and HCM & Payroll Setup on Candidate", () => {
    expect(resolveCompletionOwner("recruiter_or_hr", "direct-deposit-setup")).toBe("applicant");
    expect(resolveCompletionOwner("hr_or_payroll", "payroll-profile-creation")).toBe("applicant");
  });

  it("keeps runtime ownership unchanged for the canonical values", () => {
    expect(isApplicantCompletionOwner("applicant")).toBe(true);
    expect(isApplicantCompletionOwner("recruiter_or_hr")).toBe(false);
  });
});
