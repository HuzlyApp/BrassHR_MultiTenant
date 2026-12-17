import { describe, expect, it } from "vitest";
import {
  adminHeaderSearchShortcuts,
  applicantsResultsHref,
  searchAdminHeaderPages,
} from "@/lib/admin/admin-header-search";

describe("admin header search", () => {
  it("returns featured pages when the query is empty", () => {
    const pages = searchAdminHeaderPages("", 5);
    expect(pages.length).toBeGreaterThan(0);
    expect(pages.some((item) => item.href.includes("/admin_recruiter/"))).toBe(true);
    expect(pages.some((item) => item.href.includes("/admin_recruiter/candidates"))).toBe(false);
  });

  it("matches jobs and applicants pages by keyword", () => {
    const jobs = searchAdminHeaderPages("jobs");
    expect(jobs.some((item) => /job/i.test(item.label) || item.href.includes("/jobs"))).toBe(true);

    const applicants = searchAdminHeaderPages("candidate");
    expect(
      applicants.some(
        (item) => /applicant/i.test(item.label) || item.href.includes("/applications")
      )
    ).toBe(true);
    expect(applicants.some((item) => item.href.includes("/admin_recruiter/candidates"))).toBe(false);
  });

  it("builds enter/navigation shortcuts for a typed query", () => {
    const shortcuts = adminHeaderSearchShortcuts("Shivangi");
    expect(shortcuts[0]?.label).toMatch(/applicants/i);
    expect(shortcuts[0]?.href).toContain("/admin_recruiter/applications");
    expect(shortcuts[0]?.href).toContain("q=Shivangi");
    expect(shortcuts.some((item) => /candidates/i.test(item.label))).toBe(false);
    expect(shortcuts.some((item) => item.href.includes("/admin_recruiter/jobs?q="))).toBe(true);
    expect(applicantsResultsHref("Midwife")).toContain("/admin_recruiter/applications?q=Midwife");
  });

  it("hides Clients and Facilities pages from SMB search", () => {
    const pages = searchAdminHeaderPages("client", 8, "smb");
    expect(pages.some((item) => /clients/i.test(item.label) || item.href.includes("/clients"))).toBe(
      false
    );
    expect(
      pages.some((item) => /facilit/i.test(item.label) || item.href.includes("/facilities"))
    ).toBe(false);
    const sites = searchAdminHeaderPages("work", 8, "smb");
    expect(sites.some((item) => item.href.includes("/facilities"))).toBe(true);
  });
});
