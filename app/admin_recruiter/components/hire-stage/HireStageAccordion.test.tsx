// @vitest-environment happy-dom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CandidateWorkflowStepView } from "@/lib/onboarding/candidate-workflow-phase-view";
import type { HireStageGroup } from "@/lib/onboarding/hire-stage-groups";
import { HireStageAccordion } from "./HireStageAccordion";

vi.mock("next/image", () => ({ default: () => null }));
vi.mock("./BrandColoredSvg", () => ({ BrandColoredSvg: () => null }));
vi.mock("./HireStepTypeIcon", () => ({ HireStepTypeIcon: () => null }));

function interviewStage(step: CandidateWorkflowStepView): HireStageGroup {
  return { id: "interview-stage", name: "Interview", status: "current", summaryLabel: "Current Step", steps: [step] } as HireStageGroup;
}

describe("interview options", () => {
  it("offers Schedule and Interview Completed on the first interview, never Not Required", () => {
    const step = { id: "interview-a", title: "Interview", stepType: "interview", stepKey: "interview", displayStatus: "not_started", required: true, interview: { count: 0, latest: null } } as CandidateWorkflowStepView;
    const onScheduleInterview = vi.fn();
    const onInterviewAction = vi.fn();
    const props = { stages: [interviewStage(step)], onInspectStep: vi.fn(), onScheduleInterview, onInterviewAction };
    const { rerender } = render(<HireStageAccordion {...props} />);

    fireEvent.click(screen.getByRole("button", { name: "Schedule", exact: true }));
    expect(onScheduleInterview).toHaveBeenCalledWith(step);
    fireEvent.click(screen.getByRole("button", { name: "Interview Completed" }));
    expect(onInterviewAction).toHaveBeenCalledWith(step, "complete");
    expect(screen.queryByRole("button", { name: "Not Required" })).toBeNull();

    rerender(<HireStageAccordion {...props} stages={[interviewStage({ ...step, displayStatus: "completed" })]} />);
    expect(screen.queryByRole("button", { name: "Interview Completed" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Schedule", exact: true })).toBeNull();
  });

  it("adds Not Required on a follow-up interview", () => {
    const step = { id: "follow-up-a", title: "Follow-up interview", stepType: "follow-up-interview", stepKey: "follow-up-interview", displayStatus: "not_started", required: true, interview: { count: 0, latest: null } } as CandidateWorkflowStepView;
    const onInterviewAction = vi.fn();
    const props = { stages: [interviewStage(step)], onInspectStep: vi.fn(), onScheduleInterview: vi.fn(), onInterviewAction };
    const { rerender } = render(<HireStageAccordion {...props} />);

    fireEvent.click(screen.getByRole("button", { name: "Not Required" }));
    expect(onInterviewAction).toHaveBeenCalledWith(step, "not_required");
    expect(screen.getByRole("button", { name: "Interview Completed" })).toBeInTheDocument();

    rerender(<HireStageAccordion {...props} stages={[interviewStage({ ...step, displayStatus: "skipped" })]} />);
    expect(screen.queryByRole("button", { name: "Not Required" })).toBeNull();
    expect(screen.getByText("Not Required")).toBeInTheDocument();
  });
});
