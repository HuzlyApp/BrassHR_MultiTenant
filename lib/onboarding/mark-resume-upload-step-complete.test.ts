import { describe, expect, it, vi } from "vitest";
import {
  findResumeUploadStep,
  markResumeUploadStepComplete,
  markResumeUploadStepInProgress,
} from "@/lib/onboarding/mark-resume-upload-step-complete";
import type { TenantOnboardingConfig } from "@/lib/onboarding/types";

describe("findResumeUploadStep", () => {
  it("returns the enabled resume upload step", () => {
    const config = {
      steps: [
        {
          id: "step-1",
          step_key: "resume_upload",
          step_type: "resume_upload",
          title: "Upload Resume",
          is_enabled: true,
        },
        {
          id: "step-2",
          step_key: "professional_license",
          step_type: "professional_license",
          title: "License",
          is_enabled: true,
        },
      ],
    } as unknown as TenantOnboardingConfig;

    expect(findResumeUploadStep(config)?.id).toBe("step-1");
  });
});

describe("markResumeUploadStepComplete", () => {
  it("marks the resume upload step completed when a resume path exists", async () => {
    const updateStepStatus = vi.fn(async () => undefined);

    await markResumeUploadStepComplete({
      updateStepStatus,
      config: {
        steps: [
          {
            id: "step-1",
            step_key: "resume_upload",
            step_type: "resume_upload",
            title: "Upload Resume",
            is_enabled: true,
          },
        ],
      } as unknown as TenantOnboardingConfig,
      resumePath: "tenant/resume.pdf",
      currentStatus: "in_progress",
    });

    expect(updateStepStatus).toHaveBeenCalledWith(
      "resume_upload",
      "completed",
      { resume_path: "tenant/resume.pdf" },
      undefined
    );
  });

  it("skips when the step is already completed", async () => {
    const updateStepStatus = vi.fn(async () => undefined);

    await markResumeUploadStepComplete({
      updateStepStatus,
      resumePath: "tenant/resume.pdf",
      currentStatus: "completed",
    });

    expect(updateStepStatus).not.toHaveBeenCalled();
  });
});

describe("markResumeUploadStepInProgress", () => {
  it("marks the resume upload step in_progress after upload without completing profile review", async () => {
    const updateStepStatus = vi.fn(async () => undefined);

    await markResumeUploadStepInProgress({
      updateStepStatus,
      config: {
        steps: [
          {
            id: "step-1",
            step_key: "resume_upload",
            step_type: "resume_upload",
            title: "Upload Resume",
            is_enabled: true,
          },
        ],
      } as unknown as TenantOnboardingConfig,
      resumePath: "tenant/resume.pdf",
      currentStatus: "pending",
    });

    expect(updateStepStatus).toHaveBeenCalledWith(
      "resume_upload",
      "in_progress",
      { resume_path: "tenant/resume.pdf" },
      undefined
    );
  });

  it("never downgrades completed or skipped steps and skips if already in_progress", async () => {
    const updateStepStatus = vi.fn(async () => undefined);
    for (const status of ["completed", "skipped", "in_progress"]) {
      await markResumeUploadStepInProgress({
        updateStepStatus,
        resumePath: "tenant/resume.pdf",
        currentStatus: status,
      });
    }
    expect(updateStepStatus).not.toHaveBeenCalled();
  });
});
