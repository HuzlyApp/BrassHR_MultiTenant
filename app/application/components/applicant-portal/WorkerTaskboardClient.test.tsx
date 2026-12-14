// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
const authHeaders = vi.hoisted(() => vi.fn(async () => ({ Authorization: "Bearer applicant" })));
vi.mock("./ApplicantPortalProvider", () => ({ useApplicantPortal: () => ({ sessionReady: true, authHeaders }) }));
import { WorkerTaskboardClient } from "./WorkerTaskboardClient";
afterEach(() => vi.unstubAllGlobals());
it("loads actual assigned tasks and never shows the demo handbook rows", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ journey: {
    applicantId: "user-a", workflowName: "Cashier onboarding", workflowProgress: { percent: 50, complete: 1, total: 2 },
    steps: [{ id: "real-step", title: "Sign store policy", complete: false, status: "submitted", href: null }],
  } }) })));
  render(<WorkerTaskboardClient />);
  expect(await screen.findByText("Sign store policy")).toBeInTheDocument();
  expect(screen.queryByText("Complete Employee Handbook Acknowledgement")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Awaiting review" })).toBeDisabled();
  expect(screen.getByText(/Onboarding Workflow Progress: 50%/)).toBeInTheDocument();
});
