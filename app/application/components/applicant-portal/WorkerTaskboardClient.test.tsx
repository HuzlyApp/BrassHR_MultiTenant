// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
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
  expect(screen.queryByText("No tasks in this filter.")).not.toBeInTheDocument();
  expect(await screen.findByText("Sign store policy")).toBeInTheDocument();
  expect(screen.getAllByText("Show")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: /Completed/ }));
  expect(screen.getByText("No tasks in this filter.")).toBeVisible();
  expect(screen.queryByText("Show")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /All Tasks/ }));
  expect(screen.queryByText("Complete Employee Handbook Acknowledgement")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Awaiting review" })).toBeDisabled();
  expect(screen.getByText(/Onboarding Workflow Progress: 50%/)).toBeInTheDocument();
});
