// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import DetailedCandidateHeader from "./DetailedCandidateHeader";
vi.mock("./UpdateAssignedWorkflowControl", () => ({ default: () => null }));
vi.mock("./CandidateAvatarIcon", () => ({ default: () => null }));

describe("DetailedCandidateHeader", () => {
  it("keeps the full name and job title readable instead of ellipsizing on narrow screens (BUG-148)", () => {
    render(<DetailedCandidateHeader name="Alexandra Candidate Long Name" role="Registered Nurse Critical Care and Emergency Department" workerId="worker-a" />);
    expect(screen.getByText("Alexandra Candidate Long Name")).toHaveClass("break-words");
    expect(screen.getByText("Registered Nurse Critical Care and Emergency Department")).toHaveClass("break-words");
  });
  it("links to the hiring journey screen and does not render the Offer button", () => {
    render(<DetailedCandidateHeader name="QA Candidate" role="RN" workerId="worker-a" />);
    const link = screen.getByRole("link", { name: "Hiring journey" });
    expect(link).toHaveAttribute("href", "/admin_recruiter/new/pre-hire/worker-a");
    expect(screen.queryByRole("button", { name: /^Offer$/i })).not.toBeInTheDocument();
  });

  it("preserves job context in breadcrumb and Hiring journey link and hides redundant Back button", () => {
    render(
      <DetailedCandidateHeader
        name="Abhishek N Karla"
        role="Barista"
        workerId="worker-a"
        backHref="/admin_recruiter/applications?jobId=job-barista"
        navContext={{ from: "applications", jobId: "job-barista", jobTitle: "Barista" }}
        breadcrumbPage="applicant"
        contextJobId="job-barista"
        contextJobTitle="Barista"
      />
    );
    expect(screen.queryByRole("link", { name: "Back" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Barista" })).toHaveAttribute(
      "href",
      "/admin_recruiter/jobs/job-barista"
    );
    expect(screen.getByRole("link", { name: "Applicants" })).toHaveAttribute(
      "href",
      "/admin_recruiter/applications?jobId=job-barista"
    );
    expect(screen.getByRole("link", { name: "Hiring journey" })).toHaveAttribute(
      "href",
      "/admin_recruiter/new/pre-hire/worker-a?from=applications&jobId=job-barista&jobTitle=Barista"
    );
  });

  it("does not render the Send Offer button", () => {
    render(<DetailedCandidateHeader name="QA Candidate" role="RN" workerId="worker-a" />);
    expect(screen.queryByRole("button", { name: /send offer/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Message" })).toBeInTheDocument();
  });

  it("hides the internal job ID on the applicant details header", () => {
    render(<DetailedCandidateHeader name="Mary Fritsch" role="Senior Lean Transformation Champion" workerId="worker-a" jobId="168964" applicationDate="12/17/2026" source="Manual resume upload" />);
    expect(screen.queryByText("Job ID")).not.toBeInTheDocument();
    expect(screen.queryByText("168964")).not.toBeInTheDocument();
    expect(screen.getByText("Application Date")).toBeInTheDocument();
    expect(screen.getByText("Source")).toBeInTheDocument();
  });
});
