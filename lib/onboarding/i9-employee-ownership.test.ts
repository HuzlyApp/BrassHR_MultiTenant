import { describe, expect, it } from "vitest";
import { getWorkflowSettings, isWorkerVisibleStep, resolveCompletionOwner } from "./workflow-settings";
import { isStaffOwnedAssignedRecord } from "./assigned-workflow-steps";
import { canReviewUnlinkedRecord } from "./staff-workflow-step-review";
import { previewAudienceLabel } from "./step-preview-model";
import type { TenantOnboardingStep } from "./types";

describe("BUG-368 I-9 employee ownership", () => {
  it.each(["i9-section-1", "i9-right-to-work-verification"])("corrects old recruiter settings for %s", id => {
    const settings = { completionOwner: "recruiter_or_hr", clientPerforms: false };
    const step = { id: "step", title: "I-9 Section 1", step_key: "custom_question", is_required: true,
      metadata: { workflow_step_id: id, workflow_settings: settings } } as unknown as TenantOnboardingStep;
    expect(getWorkflowSettings(step)).toMatchObject({ completionOwner: "applicant", clientPerforms: true });
    expect(isWorkerVisibleStep(step)).toBe(true);
    expect(resolveCompletionOwner(settings.completionOwner, id)).toBe("applicant");
    expect(isStaffOwnedAssignedRecord({ step_type: id, settings })).toBe(false);
    expect(canReviewUnlinkedRecord({ stepType: id, settings })).toBe(false);
    expect(previewAudienceLabel(settings.completionOwner, id, "document_upload")).toBe("Candidate Preview");
  });
  it("keeps Section 2 assigned to staff", () => {
    expect(resolveCompletionOwner("recruiter_or_hr", "i9-section-2")).toBe("recruiter_or_hr");
  });
});
