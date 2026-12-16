import { describe, expect, it } from "vitest";
import {
  resolveFurthestStatusFromCompletedSteps,
  resolveStatusForCompletedWorkflowStep,
  shouldAdvanceToWorkflowStatus,
  rankApplicationStatuses,
  statusMatchesCompletedStep,
  type WorkflowStatusSyncLane,
  type WorkflowStatusSyncStatus,
  type WorkflowStatusSyncStep,
} from "./workflow-step-status-sync";

const statuses: WorkflowStatusSyncStatus[] = [
  { id: "new", name: "New / Not Contacted", systemKey: "new", isActive: true },
  { id: "attempted", name: "Attempted Contact", isActive: true },
  { id: "screening", name: "Screening Complete", isActive: true },
  { id: "interview-scheduled", name: "Interview Scheduled", isActive: true },
  { id: "qualified", name: "Qualified", isActive: true },
  { id: "interview-complete", name: "Interview Complete", isActive: true },
  { id: "msp", name: "Submitted to MSP", isActive: true },
  { id: "msp-approved", name: "MSP Approved", isActive: true },
  { id: "client", name: "Submitted to Client", isActive: true },
  { id: "client-approved", name: "Client Approved", isActive: true },
  { id: "closed", name: "Close Application", isActive: true },
];

const lanes: WorkflowStatusSyncLane[] = [
  { stageName: "Screening", statusId: "attempted", lane: "happy_path", sortOrder: 0 },
  { stageName: "Screening", statusId: "screening", lane: "happy_path", sortOrder: 1 },
  { stageName: "Interview", statusId: "interview-scheduled", lane: "happy_path", sortOrder: 0 },
  { stageName: "Interview", statusId: "qualified", lane: "happy_path", sortOrder: 1 },
  { stageName: "Submission", statusId: "msp", lane: "happy_path", sortOrder: 0 },
  { stageName: "Submission", statusId: "msp-approved", lane: "happy_path", sortOrder: 1 },
  { stageName: "Submission", statusId: "client", lane: "happy_path", sortOrder: 2 },
  { stageName: "Submission", statusId: "client-approved", lane: "happy_path", sortOrder: 3 },
];

function step(
  partial: Partial<WorkflowStatusSyncStep> & Pick<WorkflowStatusSyncStep, "title" | "stepType" | "status">
): WorkflowStatusSyncStep {
  return {
    required: true,
    phase: "pre_hire",
    ...partial,
  };
}

const zipstaffSteps = (overrides: Record<string, string> = {}): WorkflowStatusSyncStep[] => [
  step({
    title: "Recruiter screening",
    stepType: "recruiter-screening",
    stageName: "Screening",
    status: overrides.screening ?? "pending",
    position: 2,
  }),
  step({
    title: "Interview",
    stepType: "interview-qualification",
    stageName: "Interview",
    status: overrides.interview ?? "pending",
    position: 3,
  }),
  step({
    title: "Internal selection",
    stepType: "internal-select",
    stageName: "Interview",
    status: overrides.selection ?? "pending",
    position: 4,
  }),
  step({
    title: "Submit to MSP",
    stepType: "submit-to-msp",
    stageName: "Submission",
    status: overrides.msp ?? "pending",
    position: 5,
  }),
  step({
    title: "Submit to client",
    stepType: "submit-to-client",
    stageName: "Submission",
    status: overrides.client ?? "pending",
    position: 6,
  }),
];

describe("statusMatchesCompletedStep", () => {
  it("matches Submit to MSP with Submitted to MSP", () => {
    expect(statusMatchesCompletedStep("Submitted to MSP", "Submit to MSP")).toBe(true);
    expect(statusMatchesCompletedStep("Submitted to Client", "Submit to client")).toBe(true);
    expect(statusMatchesCompletedStep("Client Approved", "Client / facility approval")).toBe(true);
  });
});

describe("resolveStatusForCompletedWorkflowStep", () => {
  it("uses Screening Complete when the Screening stage is finished", () => {
    const steps = zipstaffSteps({ screening: "completed" });
    expect(
      resolveStatusForCompletedWorkflowStep({
        step: steps[0]!,
        steps,
        statuses,
        lanes,
      })?.name
    ).toBe("Screening Complete");
  });

  it("uses Interview Complete after the interview step when later interview tasks remain", () => {
    const steps = zipstaffSteps({ screening: "completed", interview: "completed" });
    expect(
      resolveStatusForCompletedWorkflowStep({
        step: steps[1]!,
        steps,
        statuses,
        lanes,
      })?.name
    ).toBe("Interview Complete");
  });

  it("uses Qualified when the Interview stage is finished", () => {
    const steps = zipstaffSteps({
      screening: "completed",
      interview: "completed",
      selection: "completed",
    });
    expect(
      resolveStatusForCompletedWorkflowStep({
        step: steps[2]!,
        steps,
        statuses,
        lanes,
      })?.name
    ).toBe("Qualified");
  });

  it("matches Submit to MSP to the Submission happy-path status", () => {
    const steps = zipstaffSteps({
      screening: "completed",
      interview: "completed",
      msp: "completed",
    });
    expect(
      resolveStatusForCompletedWorkflowStep({
        step: steps[3]!,
        steps,
        statuses,
        lanes,
      })?.name
    ).toBe("Submitted to MSP");
  });
});

describe("resolveFurthestStatusFromCompletedSteps", () => {
  it("advances a New candidate to Submitted to MSP after screening, interview, and MSP submit", () => {
    const steps = zipstaffSteps({
      screening: "completed",
      interview: "completed",
      msp: "completed",
    });
    expect(
      resolveFurthestStatusFromCompletedSteps({ steps, statuses, lanes })?.name
    ).toBe("Submitted to MSP");
  });
});

describe("shouldAdvanceToWorkflowStatus", () => {
  const ranked = rankApplicationStatuses({ statuses, lanes });

  it("advances New / Not Contacted even when catalog sort_order is inverted", () => {
    expect(
      shouldAdvanceToWorkflowStatus({
        current: { id: "new", name: "New / Not Contacted", systemKey: "new" },
        target: statuses.find((status) => status.id === "screening")!,
        ranked,
      })
    ).toBe(true);
  });

  it("does not move a closed application", () => {
    expect(
      shouldAdvanceToWorkflowStatus({
        current: { id: "closed", name: "Close Application" },
        target: statuses.find((status) => status.id === "msp")!,
        ranked,
      })
    ).toBe(false);
  });
});
