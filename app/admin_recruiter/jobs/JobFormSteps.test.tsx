/** @vitest-environment happy-dom */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { JobFormStepCompensation, JobFormStepRequisition, JobFormStepReview } from "./JobFormSteps";
import { JobDescriptionEditor } from "./JobDescriptionEditor";
import { JobScreeningQuestionsEditor } from "./JobScreeningQuestionsEditor";
import { defaultJobFormUiState } from "./job-form-shared";
import type { JobRequisitionInput } from "@/lib/jobs/types";

it("explains position limits, selects the old value, and bounds typed values", () => {
  const onUiChange = vi.fn();
  render(<JobFormStepRequisition job={{ sourceType: "Internal", professionId: "profession-a", employmentType: "W2" }} ui={defaultJobFormUiState()} fieldErrors={{}} professions={[]} employmentTypes={["W2"]} onJobChange={vi.fn()} onUiChange={onUiChange} />);
  const input = screen.getByLabelText("Number of Positions") as HTMLInputElement;
  const select = vi.spyOn(input, "select");
  fireEvent.focus(input);
  expect(select).toHaveBeenCalledOnce();
  expect(input).toHaveAccessibleDescription("Enter 1–999 positions. Decimals are rounded down; values outside this range are adjusted to the limit.");
  fireEvent.change(input, { target: { value: "2.5" } });
  expect(onUiChange).toHaveBeenLastCalledWith({ numberOfPositions: 2 });
  fireEvent.change(input, { target: { value: "999999999" } });
  expect(onUiChange).toHaveBeenLastCalledWith({ numberOfPositions: 999 });
  fireEvent.change(input, { target: { value: "-1" } });
  expect(onUiChange).toHaveBeenLastCalledWith({ numberOfPositions: 1 });
});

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

describe("job description editor layout", () => {
  it("constrains height with an internal vertical scrollbar and toggles expand view", () => {
    render(<JobDescriptionEditor value="<p>Long job description</p>" onChange={vi.fn()} />);
    const editor = screen.getByRole("textbox", { name: "Job description" });
    expect(editor).toHaveClass("overflow-y-auto", "min-h-[180px]", "max-h-[clamp(180px,33dvh,390px)]");

    const expandButton = screen.getByRole("button", { name: "Expand job description" });
    fireEvent.click(expandButton);

    const dialog = screen.getByRole("dialog", { name: "Expanded job description editor" });
    expect(dialog).toBeInTheDocument();
    const expandedEditor = screen.getByRole("textbox", { name: "Job description" });
    expect(expandedEditor).toHaveClass("overflow-y-auto", "flex-1");
    expect(expandedEditor.innerHTML).toContain("Long job description");

    fireEvent.click(screen.getByRole("button", { name: "Collapse job description" }));
    expect(screen.queryByRole("dialog", { name: "Expanded job description editor" })).not.toBeInTheDocument();
  });

  it("constrains the screening questions list with an internal scrollbar", () => {
    const { container } = render(
      <JobScreeningQuestionsEditor
        questions={[
          { question: "Q1", questionType: "yes_no", isRequired: true, sortOrder: 0, isActive: true, options: null },
          { question: "Q2", questionType: "yes_no", isRequired: true, sortOrder: 1, isActive: true, options: null },
        ]}
        onChange={vi.fn()}
      />
    );
    const list = container.querySelector("ol");
    expect(list).toHaveClass("job-form-scroll", "min-[700px]:overflow-y-auto", "min-[700px]:max-h-[clamp(220px,34dvh,360px)]");
  });
});
