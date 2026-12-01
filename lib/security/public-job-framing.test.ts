import { expect, it } from "vitest";
import { publicJobsFrameAncestors } from "./content-security-policy";
it.each([undefined, "*", "https:", "https://*.example.com", "http://example.com", "'none'; script-src *", "https://example.com/path", "https://user:pass@example.com"])("rejects broad or invalid frame sources: %s", raw => {
  expect(publicJobsFrameAncestors(raw)).toBe("'self'");
});
it("allows only named HTTPS embedding partners and keeps same-origin access", () => {
  expect(publicJobsFrameAncestors("* https://zipstaff.com, https://www.zipstaff.com/ https://zipstaff.com")).toBe("'self' https://zipstaff.com https://www.zipstaff.com");
});
