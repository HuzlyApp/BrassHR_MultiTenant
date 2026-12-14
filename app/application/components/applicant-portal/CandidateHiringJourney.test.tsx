// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const authHeaders = vi.fn(async () => ({ Authorization: "Bearer test" }));
vi.mock("./ApplicantPortalProvider", () => ({ useApplicantPortal: () => ({ sessionReady: true, authHeaders }) }));
import { CandidateHiringJourney } from "./CandidateHiringJourney";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });
const journey = { applicantId: "user-a", workflowName: "Nurse Hiring", frozen: false, postHireLocked: true, steps: [
  { id: "resume", title: "Add Resume", phase: "pre_hire", required: true, status: "not_started", statusLabel: "Not Started", complete: false, href: "/application/add-resume?applicationId=app-a&job_token=job-a&tenant=clinic" },
  { id: "license", title: "License", phase: "pre_hire", required: true, status: "under_review", statusLabel: "Under Review", complete: false, href: null },
] };

it("loads scoped tasks, shows review and phase gating, and refreshes recruiter progress", async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ journey }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ journey: { ...journey, steps: journey.steps.map((step) => ({ ...step, complete: true, href: null, statusLabel: "Completed" })) } }) });
  vi.stubGlobal("fetch", fetchMock);
  render(<CandidateHiringJourney applicationId="app-a" tenant="clinic" />);
  const start = await screen.findByRole("link", { name: "Start task: Add Resume" });
  expect(fetchMock.mock.calls[0][0]).toContain("/app-a/journey?tenantSlug=clinic");
  expect(screen.getByText(/Post-Hire tasks will appear/)).toBeInTheDocument();
  expect(screen.getByText(/Under Review/)).toBeInTheDocument();
  fireEvent.click(start);
  expect(localStorage.getItem("applicantId")).toBe("user-a");
  fireEvent.click(screen.getByRole("button", { name: "Refresh progress" }));
  expect(await screen.findByText("Your tasks: 2 of 2 completed")).toBeInTheDocument();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});

it("shows load failures and allows retry without claiming an empty workflow", async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Journey unavailable" }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ journey: { ...journey, steps: [] } }) });
  vi.stubGlobal("fetch", fetchMock);
  render(<CandidateHiringJourney applicationId="app-a" tenant="clinic" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Journey unavailable");
  expect(screen.queryByText(/No candidate tasks/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Refresh progress" }));
  expect(await screen.findByText(/No candidate tasks/)).toBeInTheDocument();
});
