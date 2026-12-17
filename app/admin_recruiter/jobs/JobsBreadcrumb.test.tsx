// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { JobsBreadcrumb } from "./JobsBreadcrumb";
import {
  recordRecentBreadcrumb,
  rememberApplicantsListUrl,
} from "@/lib/admin/recruiter-navigation-context";

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(cleanup);

describe("JobsBreadcrumb across recruiter screens", () => {
  it("renders job title context on job details, applicants, applicant details, hiring journey, and ai analysis", () => {
    rememberApplicantsListUrl("job-barista", "/admin_recruiter/applications?jobId=job-barista&tab=new");

    const { rerender } = render(
      <JobsBreadcrumb page="job-details" jobId="job-barista" jobTitle="Barista" />
    );
    expect(screen.getByRole("link", { name: "Jobs Dashboard" })).toHaveAttribute("href", "/admin_recruiter/jobs");
    expect(screen.getByRole("link", { name: "Jobs" })).toHaveAttribute("href", "/admin_recruiter/jobs?view=all");
    expect(screen.getByText("Barista")).toBeInTheDocument();

    rerender(<JobsBreadcrumb page="job-candidates" jobId="job-barista" jobTitle="Barista" />);
    expect(screen.getByRole("link", { name: "Barista" })).toHaveAttribute("href", "/admin_recruiter/jobs/job-barista");
    expect(screen.getByText("Applicants")).toBeInTheDocument();

    rerender(
      <JobsBreadcrumb
        page="applicant"
        jobId="job-barista"
        jobTitle="Barista"
        applicantName="Abhishek N Karla"
      />
    );
    expect(screen.getByRole("link", { name: "Barista" })).toHaveAttribute("href", "/admin_recruiter/jobs/job-barista");
    expect(screen.getByRole("link", { name: "Applicants" })).toHaveAttribute(
      "href",
      "/admin_recruiter/applications?jobId=job-barista&tab=new"
    );
    expect(screen.getByText("Abhishek N Karla")).toBeInTheDocument();

    rerender(
      <JobsBreadcrumb
        page="hiring-journey"
        jobId="job-barista"
        jobTitle="Barista"
        applicantName="Abhishek N Karla"
        applicantHref="/admin_recruiter/new/profile/w1?from=applications&jobId=job-barista"
      />
    );
    expect(screen.getByRole("link", { name: "Abhishek N Karla" })).toHaveAttribute(
      "href",
      "/admin_recruiter/new/profile/w1?from=applications&jobId=job-barista"
    );
    expect(screen.getByText("Hiring Journey")).toBeInTheDocument();

    rerender(
      <JobsBreadcrumb
        page="ai-analysis"
        jobId="job-barista"
        jobTitle="Barista"
        applicantName="Abhishek N Karla"
        applicantHref="/admin_recruiter/new/profile/w1?from=applications&jobId=job-barista"
      />
    );
    expect(screen.getByText("AI Analysis")).toBeInTheDocument();
  });

  it("shows up to 5 recent pages excluding the active page", () => {
    for (let i = 1; i <= 6; i += 1) {
      recordRecentBreadcrumb({
        key: `applicant:${i}`,
        label: `Candidate ${i}`,
        sublabel: "Barista",
        href: `/admin_recruiter/new/profile/${i}`,
        kind: "applicant",
      });
    }

    render(<JobsBreadcrumb page="dashboard" currentKey="applicant:6" />);
    const recentNav = screen.getByRole("navigation", { name: "Breadcrumb" });
    const recentLinks = recentNav.querySelectorAll("a");
    expect(recentLinks).toHaveLength(5);
    expect(recentNav.querySelectorAll("svg")).toHaveLength(5);
    for (const link of recentLinks) {
      expect(link).not.toHaveClass("border");
    }
    expect(screen.queryByRole("link", { name: /Candidate 6/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Candidate 5/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Candidate 1/ })).toBeInTheDocument();
  });

  it("strips staffing-only Applicants filters from SMB breadcrumb links", () => {
    recordRecentBreadcrumb({
      key: "applicants:all",
      label: "Applicants",
      href: "/admin_recruiter/applications?activity=at_msp_submission",
      kind: "applicants",
    });
    render(<JobsBreadcrumb page="jobs" currentKey="jobs" edition="smb" />);
    expect(screen.getByRole("link", { name: "Applicants" })).toHaveAttribute(
      "href",
      "/admin_recruiter/applications"
    );
  });
});
