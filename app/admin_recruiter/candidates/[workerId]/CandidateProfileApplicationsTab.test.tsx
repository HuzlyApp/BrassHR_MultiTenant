// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
const edition = vi.hoisted(() => ({ current: null as "smb" | "staffing" | null }));
vi.mock("@/lib/admin/hooks/use-staff-module-access", () => ({ useSeededTenantEdition: () => edition.current }));
import { CandidateProfileApplicationsTab } from "./CandidateProfileApplicationsTab";
import type { CandidateProfileApplication } from "@/lib/admin/candidate-profile-view";
const application: CandidateProfileApplication = { id: "application-a", jobRequisitionId: "job-a", jobTitle: "Nurse position", companyName: "Hospital", clientName: "Clinic", facilityName: "Unit A", workType: "W2", location: "Austin, TX", billRate: null, agreedPayRate: null, jobStatus: "open", appliedAt: "2026-11-20", status: "applied", statusName: "New Applicant", statusColor: null, statusNote: null, matchScore: null, matchCategory: null, matchStatus: null, matchFitLabel: null, resume: null };
afterEach(() => { cleanup(); edition.current = null; });
describe("candidate applications", () => {
  it("renders an existing application with its job-specific review link", () => {
    render(<CandidateProfileApplicationsTab applications={[application]} onScheduleInterview={vi.fn()} />);
    // Card + table both render (CSS toggles by breakpoint); desktop table markup stays intact.
    const links = screen.getAllByRole("link", { name: "Nurse position" });
    expect(links.length).toBeGreaterThanOrEqual(1);
    expect(links[0].getAttribute("href")).toContain("application-a");
    expect(links[0].getAttribute("href")).toContain("jobId=job-a");
    expect(screen.queryByText("This candidate has not applied to any jobs yet.")).not.toBeInTheDocument();
  });

  it("keeps desktop table classes and tablet card stack for BUG-148", () => {
    const { container } = render(
      <CandidateProfileApplicationsTab applications={[application]} onScheduleInterview={vi.fn()} />
    );
    expect(container.querySelector(".md\\:hidden")).toBeTruthy();
    expect(container.querySelector(".hidden.md\\:block")).toBeTruthy();
    expect(container.querySelector("table.min-w-\\[1100px\\]")).toBeTruthy();
  });

  it.each([
    ["staffing", 2],
    ["smb", 0],
  ] as const)("shows Bill Rate only for Staffing tenants (%s, FSD A11)", (current, expected) => {
    edition.current = current;
    render(<CandidateProfileApplicationsTab applications={[{ ...application, billRate: "$90/hr" }]} onScheduleInterview={vi.fn()} />);
    // Mobile card + desktop table each render the label and the value once.
    expect(screen.queryAllByText("Bill Rate")).toHaveLength(expected);
    expect(screen.queryAllByText("$90/hr")).toHaveLength(expected);
  });
});

describe("candidate applications edition columns (BUG-546)", () => {
  it.each([
    ["staffing", 2],
    ["smb", 0],
  ] as const)("shows Client and Facility only for Staffing tenants (%s)", (current, expected) => {
    edition.current = current;
    render(<CandidateProfileApplicationsTab applications={[application]} onScheduleInterview={vi.fn()} />);
    expect(screen.queryAllByText("Client")).toHaveLength(expected);
    expect(screen.queryAllByText("Facility")).toHaveLength(expected);
    expect(screen.queryAllByText("Clinic")).toHaveLength(expected);
    // Location and job title stay for both editions.
    expect(screen.getAllByText("Austin, TX").length).toBeGreaterThanOrEqual(1);
  });
});
