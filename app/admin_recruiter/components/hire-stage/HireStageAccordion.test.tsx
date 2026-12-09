// @vitest-environment happy-dom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CandidateWorkflowStepView } from "@/lib/onboarding/candidate-workflow-phase-view";
import type { HireStageGroup } from "@/lib/onboarding/hire-stage-groups";
import { HireStageAccordion } from "./HireStageAccordion";

vi.mock("next/image", () => ({ default: () => null }));
vi.mock("./BrandColoredSvg", () => ({ BrandColoredSvg: () => null }));
vi.mock("./HireStepTypeIcon", () => ({ HireStepTypeIcon: () => null }));

describe("interview options", () => {
  it("offers scheduling and a phone call for an unscheduled interview only", () => {
    const step = { id: "interview-a", title: "Interview", stepType: "interview", stepKey: "interview", displayStatus: "not_started", required: true, interview: { count: 0, latest: null } } as CandidateWorkflowStepView;
    const stage = { id: "interview-stage", name: "Interview", status: "current", summaryLabel: "Current Step", steps: [step] } as HireStageGroup;
    const onScheduleInterview = vi.fn();
    const onPhoneCall = vi.fn();
    const props = { stages: [stage], onInspectStep: vi.fn(), onScheduleInterview, onPhoneCall };
    const { rerender } = render(<HireStageAccordion {...props} />);

    fireEvent.click(screen.getByRole("button", { name: "Schedule", exact: true }));
    expect(onScheduleInterview).toHaveBeenCalledWith(step);
    fireEvent.click(screen.getByRole("button", { name: "Phone call" }));
    expect(onPhoneCall).toHaveBeenCalledWith(step);

    rerender(<HireStageAccordion {...props} stages={[{ ...stage, steps: [{ ...step, displayStatus: "completed" }] }]} />);
    expect(screen.queryByRole("button", { name: "Phone call" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Schedule", exact: true })).toBeNull();
  });
});
