import { describe, expect, it } from "vitest";
import {
  workerFigmaProfileTabHref,
  workerProfileHasSkillAssessmentStep,
  WORKER_FIGMA_PROFILE_TABS,
} from "./worker-profile-tabs";

describe("workerFigmaProfileTabHref", () => {
  it("keeps Activity on the worker profile with tab=activity", () => {
    expect(workerFigmaProfileTabHref("abc-123", "activity")).toBe(
      "/admin_recruiter/workers/abc-123/profile?tab=activity"
    );
  });

  it("does not deep-link Activity to candidate activities", () => {
    expect(workerFigmaProfileTabHref("abc-123", "activity")).not.toContain(
      "/admin_recruiter/new/activities/"
    );
  });

  it("includes Skill Assessment in the worker profile tab list (BUG-067)", () => {
    expect(WORKER_FIGMA_PROFILE_TABS.map((tab) => tab.id)).toContain("skill_assessment");
    expect(workerProfileHasSkillAssessmentStep({})).toBe(true);
    expect(workerFigmaProfileTabHref("abc-123", "skill_assessment")).toBe(
      "/admin_recruiter/workers/abc-123/profile?tab=skill_assessment"
    );
  });
});
