/** @vitest-environment happy-dom */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { JobFormStepCompensation, JobFormStepReview } from "./JobFormSteps";
import { defaultJobFormUiState } from "./job-form-shared";
import type { JobRequisitionInput } from "@/lib/jobs/types";

describe("job compensation feedback", () => {
  it.each([
    { sourceType: "Internal" as const },
    { sourceType: "MSP" as const, placementType: "Recruit_and_Release" as const },
  ])("shows and clears negative hours feedback for $sourceType", (source) => {
    const job: JobRequisitionInput = { ...source, employmentType: "W2", hoursPerWeek: -1 };
    const props = { ui: defaultJobFormUiState(), onJobChange: vi.fn(), onUiChange: vi.fn() };
    const view = render(<JobFormStepCompensation {...props} job={job} fieldErrors={{}} />);
    const hours = screen.getByLabelText("Fixed at");
    expect(hours).toHaveAttribute("aria-invalid", "true");
    expect(hours).toHaveAccessibleDescription("Hours per week cannot be negative.");
    view.rerender(<JobFormStepCompensation {...props} job={{ ...job, hoursPerWeek: 40 }} fieldErrors={{}} />);
    expect(hours).toHaveAttribute("aria-invalid", "false");
    expect(screen.queryByText("Hours per week cannot be negative.")).not.toBeInTheDocument();
    view.rerender(<JobFormStepCompensation {...props} job={job} fieldErrors={{ hoursPerWeek: "Enter valid expected hours." }} />);
    expect(hours).toHaveAccessibleDescription("Enter valid expected hours.");
  });
  it("shows negative minimum and maximum errors beside their inputs", () => {
    render(<JobFormStepCompensation job={{ sourceType: "Internal", professionId: "profession-a", employmentType: "W2", payRateMin: -5, payRateMax: -1 }} ui={{ ...defaultJobFormUiState(), showPayBy: "Range" }} fieldErrors={{ payRateMin: "Pay rate cannot be negative.", payRateMax: "Maximum pay rate cannot be negative." }} onJobChange={vi.fn()} onUiChange={vi.fn()} />);
    expect(screen.getByText("Pay rate cannot be negative.")).toBeInTheDocument();
    expect(screen.getByText("Maximum pay rate cannot be negative.")).toBeInTheDocument();
  });
  it.each([0, 99999999])("warns before publishing suspicious pay %s without silently changing it", (payRateMin) => {
    render(<JobFormStepCompensation job={{ sourceType: "Internal", professionId: "profession-a", employmentType: "W2", payRateMin }} ui={defaultJobFormUiState()} fieldErrors={{}} onJobChange={vi.fn()} onUiChange={vi.fn()} />);
    const warning = screen.getByRole("alert");
    expect(warning).toHaveTextContent("review this pay rate before publishing");
    expect(warning.className).toMatch(/text-rose-600/);
  });
  it.each([
    { payRateMin: 0, payRateMax: 0 },
    { payRateMin: 9999999, payRateMax: 99999999 },
    { payRateMin: 40, payRateMax: 99999999 },
  ])("keeps the warning when advancing to Review for %j", (rates) => {
    const job: JobRequisitionInput = { sourceType: "Internal", professionId: "profession-a", employmentType: "W2", ...rates };
    const ui = { ...defaultJobFormUiState(), showPayBy: "Range" };
    const view = render(<JobFormStepCompensation job={job} ui={ui} fieldErrors={{}} onJobChange={vi.fn()} onUiChange={vi.fn()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("review this pay rate before publishing");
    view.rerender(<JobFormStepReview job={job} ui={ui} professionName="Nursing" onEditField={vi.fn()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("review this pay rate before publishing");
    view.rerender(<JobFormStepReview job={{ ...job, payRateMin: 40, payRateMax: 50 }} ui={ui} professionName="Nursing" onEditField={vi.fn()} />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
