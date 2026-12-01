import { describe, expect, it } from "vitest";
import config from "../../next.config";

describe("BUG-316 short create-job URL", () => {
  it("redirects the exact short path before the public job-token route without looping", async () => {
    const redirects = await config.redirects!();
    expect(redirects.find(rule => rule.source === "/jobs/new")).toEqual({
      source: "/jobs/new", destination: "/admin_recruiter/jobs/new", permanent: false,
    });
    expect(redirects.some(rule => rule.source === "/admin_recruiter/jobs/new")).toBe(false);
    // No token wildcard: real public job links continue through /jobs/[token].
    expect(redirects.some(rule => rule.source === "/jobs/:token")).toBe(false);
  });
});
