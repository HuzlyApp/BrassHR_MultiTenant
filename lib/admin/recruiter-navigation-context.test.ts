// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import {
  appendNavContextParams,
  getRememberedApplicantsListUrl,
  getRememberedJobTitle,
  MAX_RECENT_BREADCRUMBS,
  readRecentBreadcrumbs,
  recordRecentBreadcrumb,
  rememberApplicantsListUrl,
  rememberJobTitle,
  sanitizeRecruiterHrefForEdition,
} from "./recruiter-navigation-context";

beforeEach(() => {
  sessionStorage.clear();
});

describe("recruiter navigation context", () => {
  it("caps previous breadcrumbs at 5 and truncates the trail on a revisit", () => {
    for (let i = 1; i <= 7; i += 1) {
      recordRecentBreadcrumb({
        key: `applicant:${i}`,
        label: `Applicant ${i}`,
        sublabel: "Barista",
        href: `/admin_recruiter/new/profile/${i}?from=applications&jobId=job-1`,
        kind: "applicant",
      });
    }

    const items = readRecentBreadcrumbs("applicant:7");
    expect(items).toHaveLength(MAX_RECENT_BREADCRUMBS);
    expect(items.map((item) => item.label)).toEqual([
      "Applicant 2", "Applicant 3", "Applicant 4", "Applicant 5", "Applicant 6",
    ]);

    // Revisit the oldest retained page: later pages leave the navigation trail.
    recordRecentBreadcrumb({
      key: "applicant:2",
      label: "Applicant 2",
      sublabel: "Barista",
      href: "/admin_recruiter/new/profile/2?from=applications&jobId=job-1",
      kind: "applicant",
    });

    expect(readRecentBreadcrumbs("applicant:2")).toEqual([]);
    expect(readRecentBreadcrumbs().map((item) => item.key)).toEqual(["applicant:2"]);
  });

  it("remembers job-scoped applicants URLs and job titles", () => {
    rememberJobTitle("job-barista", "Barista");
    rememberApplicantsListUrl("job-barista", "/admin_recruiter/applications?jobId=job-barista&tab=new");

    expect(getRememberedJobTitle("job-barista")).toBe("Barista");
    expect(getRememberedApplicantsListUrl("job-barista")).toBe(
      "/admin_recruiter/applications?jobId=job-barista&tab=new"
    );
    expect(getRememberedApplicantsListUrl("job-other")).toBe(
      "/admin_recruiter/applications?jobId=job-other"
    );
    expect(getRememberedApplicantsListUrl(null)).toBe("/admin_recruiter/applications");
  });

  it("appends navigation context params without dropping existing query params", () => {
    expect(
      appendNavContextParams("/admin_recruiter/new/pre-hire/w1?tab=pre_hire", {
        from: "applications",
        jobId: "job-barista",
        jobTitle: "Barista",
      })
    ).toBe(
      "/admin_recruiter/new/pre-hire/w1?tab=pre_hire&from=applications&jobId=job-barista&jobTitle=Barista"
    );
  });

  it("strips staffing-only activity and tab params from SMB breadcrumbs", () => {
    expect(
      sanitizeRecruiterHrefForEdition(
        "/admin_recruiter/applications?jobId=job-1&activity=at_msp_submission",
        "smb"
      )
    ).toBe("/admin_recruiter/applications?jobId=job-1");
    expect(
      sanitizeRecruiterHrefForEdition(
        "/admin_recruiter/applications?activity=at_msp_submission",
        "smb"
      )
    ).toBe("/admin_recruiter/applications");
    expect(
      sanitizeRecruiterHrefForEdition(
        "/admin_recruiter/applications?jobId=job-1&activity=at_msp_submission",
        "staffing"
      )
    ).toBe("/admin_recruiter/applications?jobId=job-1&activity=at_msp_submission");
  });
});
