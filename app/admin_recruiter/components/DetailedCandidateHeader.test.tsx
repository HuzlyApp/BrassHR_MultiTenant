// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import DetailedCandidateHeader from "./DetailedCandidateHeader";
const mocks = vi.hoisted(() => ({ canEdit: true }));
vi.mock("@/lib/admin/hooks/use-staff-module-access", () => ({ usePathModulePermission: () => ({ canEdit: mocks.canEdit }) }));
vi.mock("@/lib/staff-auth-headers", () => ({ staffFetchInit: async () => ({ credentials: "include" }) }));
vi.mock("./UpdateAssignedWorkflowControl", () => ({ default: () => null }));
vi.mock("./CandidateAvatarIcon", () => ({ default: () => null }));
vi.mock("next/dynamic", () => ({ default: () => (props: { error?: string; inspection?: { step: { title: string } }; onOpenChange: (open: boolean) => void }) => <div role="dialog">
  {props.error ? <p role="alert">{props.error}</p> : props.inspection?.step.title}
  <button onClick={() => props.onOpenChange(false)}>Close offer</button>
</div> }));
afterEach(() => vi.unstubAllGlobals());
beforeEach(() => { mocks.canEdit = true; });
const offer = { id: "offer-step", title: "Offer Acceptance", stepType: "offer-acceptance", status: "pending" };

describe("candidate offer entry points", () => {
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

  it("preserves job context in Back link, breadcrumb, and Hiring journey link", () => {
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
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute(
      "href",
      "/admin_recruiter/applications?jobId=job-barista"
    );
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

  it("Send Offer opens the assigned offer for review without sending an email", async () => {
    const fetcher = vi.fn(async (url: string) => Response.json(url.endsWith("workflow-phases")
      ? { preHire: { steps: [offer] } } : { kind: "offer", step: offer }));
    vi.stubGlobal("fetch", fetcher);
    render(<DetailedCandidateHeader name="QA Candidate" role="RN" workerId="worker-a" />);
    expect(fetcher).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Send Offer", exact: true }));
    expect(await screen.findByText("Offer Acceptance")).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledWith("/api/admin/candidates/worker-a/workflow-steps/offer-step", expect.objectContaining({ credentials: "include" }));
    expect(fetcher.mock.calls).toHaveLength(2);
    expect(fetcher.mock.calls.every(call => !(call[1] as RequestInit | undefined)?.method)).toBe(true);
  });

  it("explains missing offer configuration instead of sending or creating an offer", async () => {
    const fetcher = vi.fn(async () => Response.json({ preHire: { steps: [] } }));
    vi.stubGlobal("fetch", fetcher);
    render(<DetailedCandidateHeader name="QA Candidate" role="RN" workerId="worker-a" />);
    fireEvent.click(screen.getByRole("button", { name: "Send Offer", exact: true }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No Offer Acceptance step is assigned");
    expect(fetcher).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Close offer" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Send Offer", exact: true })).toBeEnabled());
  });

  it("requires edit access and an application", () => {
    mocks.canEdit = false;
    const { rerender } = render(<DetailedCandidateHeader name="QA Candidate" role="RN" workerId="worker-a" />);
    expect(screen.getByRole("button", { name: "Send Offer", exact: true })).toBeDisabled();
    rerender(<DetailedCandidateHeader name="QA Candidate" role="RN" workerId="worker-a" hasApplication={false} />);
    expect(screen.queryByRole("button", { name: "Send Offer", exact: true })).not.toBeInTheDocument();
  });
});
