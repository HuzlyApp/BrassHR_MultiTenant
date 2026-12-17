// @vitest-environment happy-dom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  searchParams: new URLSearchParams("jobId=all"),
  fetch: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/admin_recruiter/applications/review",
  useSearchParams: () => mocks.searchParams,
}));

vi.mock("@/app/components/tenant/TenantBrandingContext", () => ({
  useTenantBranding: () => ({
    primaryHex: "#D19D36",
    secondaryHex: "#012352",
    companyName: "Test Company",
  }),
}));

vi.mock("@/app/components/BrandedSvgIcon", () => ({
  default: () => <span data-testid="branded-svg" />,
}));

vi.mock("@/app/admin_recruiter/components/AddCallLogModal", () => ({ default: () => null }));
vi.mock("@/app/admin_recruiter/components/CandidateChatPopup", () => ({ default: () => null }));
vi.mock("@/app/admin_recruiter/components/CandidateCommunicationDialog", () => ({ default: () => null }));
vi.mock("@/app/admin_recruiter/calendar/components/ScheduleInterviewModal", () => ({
  ScheduleInterviewModal: () => null,
}));
vi.mock("./CandidateActivityTimeline", () => ({ CandidateActivityTimeline: () => null }));
vi.mock("./MspSubmissionPanel", () => ({ MspSubmissionPanel: () => null }));
vi.mock("./ReplaceResumeConfirmModal", () => ({ ReplaceResumeConfirmModal: () => null }));
vi.mock("./ResumeHistoryModal", () => ({ ResumeHistoryModal: () => null }));

import { ApplicantsFilterBar } from "./ApplicantsFilterBar";
import JobCandidateReviewClient from "./JobCandidateReviewClient";

describe("Applicant Overview entrypoint & review screen", () => {
  beforeEach(() => {
    mocks.replace.mockReset();
    mocks.searchParams = new URLSearchParams("jobId=all");
    mocks.fetch.mockReset();
    vi.stubGlobal("fetch", mocks.fetch);
    mocks.fetch.mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url === "/api/admin/jobs") {
        return Promise.resolve(
          Response.json({
            jobs: [
              {
                id: "job-1",
                public_title: "Guidewire BillingCenter Lead",
                location: "Cary, North Carolina",
                facility: null,
                facility_name: null,
              },
              {
                id: "job-2",
                public_title: "Senior Oracle Apps DBA",
                location: "Jacksonville, Florida",
                facility: null,
                facility_name: null,
              },
            ],
          })
        );
      }
      if (url.startsWith("/api/admin/job-applications?")) {
        return Promise.resolve(
          Response.json({
            applications: [
              {
                id: "app-2",
                status: "new",
                status_id: null,
                created_at: "2026-12-01T10:00:00Z",
                submitted_at: "2026-12-01T10:00:00Z",
                job_requisition_id: "job-2",
                worker_id: "w-2",
                job_requisitions: { public_title: "Senior Oracle Apps DBA", location: "Jacksonville, Florida" },
                applicant_profiles: { first_name: "Bob", last_name: "Smith", email: "bob@example.com" },
              },
            ],
          })
        );
      }
      if (url === "/api/admin/job-applications") {
        return Promise.resolve(
          Response.json({
            applications: [
              {
                id: "app-1",
                status: "new",
                status_id: null,
                created_at: "2026-12-02T10:00:00Z",
                submitted_at: "2026-12-02T10:00:00Z",
                job_requisition_id: "job-1",
                worker_id: "w-1",
                job_requisitions: { public_title: "Guidewire BillingCenter Lead", location: "Cary, North Carolina" },
                applicant_profiles: { first_name: "Alice", last_name: "Jones", email: "alice@example.com" },
              },
              {
                id: "app-2",
                status: "new",
                status_id: null,
                created_at: "2026-12-01T10:00:00Z",
                submitted_at: "2026-12-01T10:00:00Z",
                job_requisition_id: "job-2",
                worker_id: "w-2",
                job_requisitions: { public_title: "Senior Oracle Apps DBA", location: "Jacksonville, Florida" },
                applicant_profiles: { first_name: "Bob", last_name: "Smith", email: "bob@example.com" },
              },
            ],
          })
        );
      }
      if (url.startsWith("/api/admin/application-statuses")) {
        return Promise.resolve(
          Response.json({
            statuses: [
              { id: "st-1", name: "Attempted Contact", systemKey: null, sortOrder: 1 },
              { id: "st-2", name: "Screening Complete", systemKey: null, sortOrder: 2 },
            ],
          })
        );
      }
      if (url.startsWith("/api/admin/worker-profile")) {
        const isBob = url.includes("workerId=w-2");
        return Promise.resolve(
          Response.json({
            worker: isBob
              ? { id: "w-2", first_name: "Bob", last_name: "Smith", email: "bob@example.com" }
              : { id: "w-1", first_name: "Alice", last_name: "Jones", email: "alice@example.com" },
            requirements: null,
          })
        );
      }
      return Promise.resolve(Response.json({}));
    });
  });

  it("renders the Applicant Overview button beside Archived Applicants in ApplicantsFilterBar", () => {
    render(
      <ApplicantsFilterBar
        applicantQuery=""
        onApplicantQueryChange={vi.fn()}
        keywordQuery=""
        onKeywordQueryChange={vi.fn()}
        onSearch={vi.fn()}
        roleFilter="All jobs"
        onRoleFilterChange={vi.fn()}
        clientFilter="All"
        onClientFilterChange={vi.fn()}
        matchFilter="All"
        onMatchFilterChange={vi.fn()}
        ownerFilter="All"
        onOwnerFilterChange={vi.fn()}
        highlightMultiJob={false}
        onHighlightMultiJobChange={vi.fn()}
        onAddApplicant={vi.fn()}
        onMatchToJob={vi.fn()}
        onViewArchivedApplicants={vi.fn()}
        archivedApplicantsCount={14}
        applicantOverviewHref="/admin_recruiter/applications/review?applicationId=dc40c79b-d178-4856-8e0c-c6159f0b3c71&jobId=54300404-0618-46d5-a6ea-5a1770970368"
        viewMode="table"
        onViewModeChange={vi.fn()}
      />
    );

    const overviewLink = screen.getByRole("link", { name: "Applicant Overview" });
    expect(overviewLink).toHaveAttribute(
      "href",
      "/admin_recruiter/applications/review?applicationId=dc40c79b-d178-4856-8e0c-c6159f0b3c71&jobId=54300404-0618-46d5-a6ea-5a1770970368"
    );
    expect(screen.getByRole("button", { name: /Archived Applicants/i })).toBeInTheDocument();
  });

  it.each(["foreign-application", "00000000-0000-0000-0000-000000000000"])("preserves an unavailable requested application %s without opening another applicant", async (id) => {
    mocks.searchParams = new URLSearchParams({ jobId: "all", applicationId: id });
    render(<JobCandidateReviewClient />);
    await screen.findByRole("heading", { name: "Application not found" });
    expect(screen.getByRole("link", { name: "Back to Applicants" })).toHaveAttribute("href", "/admin_recruiter/applications");
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: "Alice Jones" })).not.toBeInTheDocument();
    expect(mocks.fetch.mock.calls.some(([url]) => String(url).startsWith("/api/admin/worker-profile"))).toBe(false);
  });

  it("loads all applicants across jobs in All Jobs mode and provides job search + All Jobs in dropdown", async () => {
    render(<JobCandidateReviewClient />);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Alice Jones" })).toBeInTheDocument();
      expect(screen.getAllByText("Alice Jones").length).toBeGreaterThanOrEqual(2);
      expect(screen.getByText("Bob Smith")).toBeInTheDocument();
    });

    expect(screen.getByRole("heading", { name: "All Applicants" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "All Candidates" })).not.toBeInTheDocument();

    const applicantSearch = screen.getByRole("searchbox", { name: "Search applicants" });
    fireEvent.change(applicantSearch, { target: { value: "Bob" } });
    expect(screen.getByText("1 of 1")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Bob Smith" })).toBeInTheDocument();
      expect(screen.queryByText("Alice Jones")).not.toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Clear applicant search" }));
    expect(screen.getByText("1 of 2")).toBeInTheDocument();

    expect(screen.getByRole("button", { name: /All Jobs/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /All Jobs/i }));

    const searchInput = screen.getByRole("searchbox", { name: "Search jobs" });
    expect(searchInput).toBeInTheDocument();
    expect(screen.getByText(/Show applicants across all jobs \(2\)/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Guidewire BillingCenter Lead.*Cary, North Carolina/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Senior Oracle Apps DBA.*Jacksonville, Florida/i })).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: "Oracle" } });
    expect(screen.queryByRole("button", { name: /Guidewire BillingCenter Lead.*Cary, North Carolina/i })).not.toBeInTheDocument();
    const oracleOption = screen.getByRole("button", { name: /Senior Oracle Apps DBA.*Jacksonville, Florida/i });
    expect(oracleOption).toBeInTheDocument();

    fireEvent.click(oracleOption);
    expect(mocks.replace).toHaveBeenCalledWith(
      "/admin_recruiter/applications/review?jobId=job-2"
    );
  });

  it("shows '<Job Title>\\'s Applicants' when a specific job is selected", async () => {
    mocks.searchParams = new URLSearchParams("jobId=job-2");
    render(<JobCandidateReviewClient />);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Senior Oracle Apps DBA's Applicants" })
      ).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Bob Smith" })).toBeInTheDocument();
    });
    expect(screen.queryByRole("link", { name: "All Candidates" })).not.toBeInTheDocument();
    expect(screen.getAllByText("Jacksonville, Florida").length).toBeGreaterThan(0);

    const moreButton = screen.getByRole("button", { name: "More" });
    fireEvent.click(moreButton);
    const statusMenu = screen.getByRole("menu", { name: "Change application status" });
    expect(statusMenu).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Attempted Contact" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Screening Complete" })).toBeInTheDocument();
  });
});
