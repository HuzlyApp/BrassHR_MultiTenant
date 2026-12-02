import { describe, expect, it } from "vitest";
import { formatCandidateStepReadyNotification } from "@/lib/onboarding/notify-candidate-step-ready";
import { stepReadyTemplateKey } from "@/lib/onboarding/step-ready-email";

describe("formatCandidateStepReadyNotification", () => {
  it("includes the job title when available", () => {
    expect(
      formatCandidateStepReadyNotification({
        nextStepTitle: "Skill Assessment",
        jobTitle: "RN Night Shift",
      })
    ).toEqual({
      title: "Skill Assessment is ready for RN Night Shift",
      body: 'Complete "Skill Assessment" for RN Night Shift to continue your application.',
    });
  });

  it("falls back when job title is missing", () => {
    expect(
      formatCandidateStepReadyNotification({
        nextStepTitle: "References",
      })
    ).toEqual({
      title: "References is ready",
      body: 'Complete "References" to continue your application.',
    });
  });

  it("returns null for empty step titles", () => {
    expect(formatCandidateStepReadyNotification({ nextStepTitle: "  " })).toBeNull();
  });
});

describe("stepReadyTemplateKey for portal type", () => {
  it("uses pre-hire and post-hire notification types", () => {
    expect(stepReadyTemplateKey("pre_hire")).toBe("next_step_ready");
    expect(stepReadyTemplateKey("post_hire")).toBe("post_hire_step_ready");
  });
});
