import { expect, it } from "vitest";
import { candidateHiringJourney } from "./hiring-journey";
import { mapAssignedStepsToDynamicProgress } from "@/lib/onboarding/map-dynamic-admin-progress";
import type { CandidateWorkflowPhaseView, CandidateWorkflowStepView } from "@/lib/onboarding/candidate-workflow-phase-view";
const step = (id: string, phase: "pre_hire" | "post_hire", completed = false): CandidateWorkflowStepView => ({ id, snapshotStepId: id, tenantStepId: id, title: id, stepKey: "resume_upload", stepType: "resume-basic-profile", onboardingType: "resume_upload", phase, required: true, status: completed ? "completed" : "pending", displayStatus: completed ? "completed" : "not_started", candidateOwned: true, inspectable: true, unmatched: false, assignedAt: null, completedAt: null, settings: {} });
const context = { applicationId: "application-a", applicantId: "user-a", jobToken: "token-a", tenant: "tenant-a", frozen: false };
it.each([false, true])("matches Profile/admin workflow totals when post-hire is unlocked=%s", unlocked => {
  const pre = [step("resume", "pre_hire", true), step("documents", "pre_hire")];
  const post = [step("payroll", "post_hire")];
  const view = { currentWorkflowName: "QA workflow", preHire: { steps: pre }, postHire: { steps: post }, workflowHasPostHireSteps: true, postHireUnlocked: unlocked, postHireVisible: unlocked } as CandidateWorkflowPhaseView;
  const expected = mapAssignedStepsToDynamicProgress([...pre, ...post]);
  const result = candidateHiringJourney(view, context);
  expect(result.workflowProgress).toEqual({ complete: expected.completedSteps, total: expected.totalSteps, percent: expected.completionPercent });
  expect(result.workflowProgress).toEqual({ complete: 1, total: 3, percent: 33 });
  expect(result.steps.some(task => task.id === "payroll")).toBe(unlocked);
});
it("does not expose staff-only details while including staff steps in the shared total", () => {
  const internal = { ...step("internal", "pre_hire"), candidateOwned: false, reviewNote: "Private HR note", settings: { private: "secret" } };
  const view = { preHire: { steps: [internal] }, postHire: null, postHireUnlocked: false, workflowHasPostHireSteps: false } as CandidateWorkflowPhaseView;
  const result = candidateHiringJourney(view, context);
  expect(result.steps).toEqual([]);
  expect(result.workflowProgress.total).toBe(1);
  expect(JSON.stringify(result)).not.toMatch(/Private HR note|secret|reviewNote|settings/);
});
