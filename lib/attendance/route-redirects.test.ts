import { describe, expect, it } from "vitest";
import config from "../../next.config";

describe("legacy attendance URLs", () => {
  it("routes both stale timesheet paths to the protected admin page", async () => {
    const redirects = await config.redirects!();
    for (const source of ["/attendance/timesheets", "/admin_recruiter/attendance/timesheets"]) {
      expect(redirects.find(rule => rule.source === source)).toMatchObject({
        destination: "/admin_recruiter/timesheets", permanent: false,
      });
    }
    expect(redirects.some(rule => rule.source === "/admin_recruiter/timesheets")).toBe(false);
  });
});
