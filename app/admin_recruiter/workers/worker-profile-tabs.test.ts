import { describe, expect, it } from "vitest";
import { workerFigmaProfileTabHref } from "./worker-profile-tabs";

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
});
