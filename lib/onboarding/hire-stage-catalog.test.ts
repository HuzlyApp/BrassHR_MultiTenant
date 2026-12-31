import { describe, expect, it } from "vitest";
import { canvasStepPhaseStageLabel } from "./hire-stage-catalog";
import { applyWorkflowNodeDataPatch } from "./apply-workflow-node-patch";
import { normalizeWorkflowNodeSettings } from "./normalize-workflow-settings";

describe("canvasStepPhaseStageLabel", () => {
  it("shows the catalog stage for a pre-hire step", () => {
    expect(
      canvasStepPhaseStageLabel({
        phase: "pre_hire",
        stepKey: "manager-approval",
      })
    ).toBe("Pre-Hire - Offer & Agreement");
  });

  it("uses SMB pre-hire stage labels when edition is smb", () => {
    expect(
      canvasStepPhaseStageLabel({
        phase: "pre_hire",
        stepKey: "resume-basic-profile",
        edition: "smb",
      })
    ).toBe("Pre-Hire - Applied");
    expect(
      canvasStepPhaseStageLabel({
        phase: "pre_hire",
        stepKey: "background-check",
        edition: "smb",
      })
    ).toBe("Pre-Hire - Checks");
    expect(
      canvasStepPhaseStageLabel({
        phase: "pre_hire",
        stepKey: "authorization-esign",
        edition: "smb",
      })
    ).toBe("Pre-Hire - Conditional Offer");
    expect(
      canvasStepPhaseStageLabel({
        phase: "pre_hire",
        stepKey: "manager-approval",
        edition: "smb",
      })
    ).toBe("Pre-Hire - Offer");
    expect(
      canvasStepPhaseStageLabel({
        phase: "pre_hire",
        stepKey: "hr-final-approval",
        edition: "smb",
      })
    ).toBe("Pre-Hire - Hire");
    expect(
      canvasStepPhaseStageLabel({
        phase: "pre_hire",
        stepKey: "manager-approval",
        stageName: "Offer and agreement",
        edition: "smb",
      })
    ).toBe("Pre-Hire - Offer");
  });

  it("keeps always-optional compliance steps optional in workflow builder patches", () => {
    for (const stepId of [
      "credential-license-verification",
      "ssn-identity-verification",
      "adverse-action-process",
    ]) {
      const patched = applyWorkflowNodeDataPatch(
        {
          stepId,
          label: stepId,
          required: true,
          day: 1,
          settings: normalizeWorkflowNodeSettings(null, { required: true }),
        },
        { required: true }
      );
      expect(patched.required).toBe(false);
      expect(patched.settings.required).toBe(false);
    }
  });

  it("prefers the stage saved on the step", () => {
    expect(
      canvasStepPhaseStageLabel({
        phase: "pre_hire",
        stepKey: "manager-approval",
        stageName: "Compliance",
      })
    ).toBe("Pre-Hire - Compliance");
  });

  it("uses the post-hire stage for a post-hire step", () => {
    expect(
      canvasStepPhaseStageLabel({
        phase: "post_hire",
        stepKey: "tax-forms",
      })
    ).toBe("Post-Hire - Payroll & Pay");
  });

  it("ignores a pre-hire stage name on a post-hire step and uses the post-hire catalog", () => {
    expect(
      canvasStepPhaseStageLabel({
        phase: "post_hire",
        stepKey: "tax-forms",
        stageName: "Intake",
      })
    ).toBe("Post-Hire - Payroll & Pay");
  });

  it("shows only the phase when the step has no stage", () => {
    expect(
      canvasStepPhaseStageLabel({
        phase: "pre_hire",
        stepKey: "not-a-library-step",
      })
    ).toBe("Pre-Hire");
  });
});
