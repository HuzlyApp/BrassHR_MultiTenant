/** @vitest-environment happy-dom */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { JobFormStepCompensation, JobFormStepMspDetails, JobFormStepRequisition, JobFormStepReview, JobFormWorkflowBanner } from "./JobFormSteps";
import { JobDescriptionEditor } from "./JobDescriptionEditor";
import { JobScreeningQuestionsEditor } from "./JobScreeningQuestionsEditor";
import { JobReviewEditModal } from "./JobReviewEditModal";
import { defaultJobFormUiState } from "./job-form-shared";
import type { JobRequisitionInput } from "@/lib/jobs/types";

it("shows Department and Location on the SMB requisition step only", () => {
  const props = {
    job: { sourceType: "Internal" as const, employmentType: "W2" as const },
    ui: defaultJobFormUiState(),
    fieldErrors: {},
    professions: [],
    employmentTypes: ["W2" as const],
    onJobChange: vi.fn(),
    onUiChange: vi.fn(),
    departments: [{ id: "dept-1", name: "Kitchen" }],
    locations: [{ id: "site-1", name: "Austin Store" }],
  };
  const staffing = render(<JobFormStepRequisition {...props} />);
  expect(screen.queryByLabelText(/^Department/)).not.toBeInTheDocument();
  expect(screen.queryByLabelText(/^Location/)).not.toBeInTheDocument();
  const jobTitle = screen.getByLabelText(/^Job Title/);
  const profession = screen.getByLabelText(/^Profession/);
  expect(jobTitle.closest(".grid")).toBe(profession.closest(".grid"));
  expect(jobTitle.closest(".grid")).toHaveClass("min-[700px]:grid-cols-2");
  expect(screen.getByLabelText("Application Deadline").closest(".grid")).toHaveClass("min-[700px]:grid-cols-2");

  staffing.rerender(<JobFormStepRequisition {...props} isSmb />);
  expect(screen.getByLabelText(/^Department/)).toBeInTheDocument();
  expect(screen.getByLabelText(/^Location/)).toBeInTheDocument();
  const smbJobTitle = screen.getByLabelText(/^Job Title/);
  const smbRequisitionNumber = screen.getByLabelText("Requisition #");
  const smbProfession = screen.getByLabelText(/^Profession/);
  expect(smbJobTitle.closest(".grid")).toBe(smbRequisitionNumber.closest(".grid"));
  expect(smbJobTitle.closest(".grid")).toHaveClass("min-[700px]:grid-cols-2");
  expect(smbProfession.closest(".grid")).toBe(screen.getByLabelText("Application Deadline").closest(".grid"));
  expect(smbProfession.closest(".grid")).toHaveClass("min-[700px]:grid-cols-2");
});

it.each(["Recruit_and_Release" as const, "Recruit_and_EOR" as const])(
  "arranges %s MSP fields in 50% two-column rows",
  (placementType) => {
    render(
      <JobFormStepMspDetails
        job={{ sourceType: "MSP", placementType, employmentType: "W2" }}
        ui={defaultJobFormUiState()}
        fieldErrors={{}}
        professions={[{ id: "rn", name: "Registered Nurse" }]}
        onJobChange={vi.fn()}
        onUiChange={vi.fn()}
      />
    );
    const titleGrid = screen.getByLabelText(/^Source Job Title/).closest(".grid");
    expect(titleGrid).toBe(screen.getByLabelText(/^Profession/).closest(".grid"));
    expect(titleGrid).toHaveClass("min-[700px]:grid-cols-2");

    const refGrid = screen.getByLabelText("Internal Reference / Source Job ID").closest(".grid");
    expect(refGrid).toBe(screen.getByLabelText("MSP Name").closest(".grid"));
    expect(refGrid).toHaveClass("min-[700px]:grid-cols-2");

    const clientGrid = screen.getByLabelText("Contract Group / Client").closest(".grid");
    expect(clientGrid).toBe(screen.getByLabelText("Direct Source Job URL").closest(".grid"));
    expect(clientGrid).toHaveClass("min-[700px]:grid-cols-2");

    const matchGrid = screen.getByLabelText("Acceptable Match Rate").closest(".grid");
    expect(matchGrid).toBe(screen.getByLabelText("Work Location Type").closest(".grid"));
    expect(matchGrid).toHaveClass("min-[700px]:grid-cols-2");
  }
);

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

describe("review screening questions modal", () => {
  it("opens screeningQuestions field instead of jobDescription when editing screening questions on review", () => {
    const onEditField = vi.fn();
    const job: JobRequisitionInput = { sourceType: "Internal", professionId: "profession-a", employmentType: "W2" };
    const ui = defaultJobFormUiState();
    const { rerender } = render(
      <JobFormStepReview job={job} ui={ui} professionName="Nursing" onEditField={onEditField} screeningQuestions={[]} />
    );

    const addButtons = screen.getAllByRole("button", { name: "Add screening questions" });
    expect(addButtons).toHaveLength(2);
    for (const button of addButtons) {
      onEditField.mockClear();
      fireEvent.click(button);
      expect(onEditField).toHaveBeenLastCalledWith("screeningQuestions");
    }

    rerender(
      <JobFormStepReview
        job={job}
        ui={ui}
        professionName="Nursing"
        onEditField={onEditField}
        screeningQuestions={[
          { id: "q-removed", question: "Old question", questionType: "yes_no", isRequired: true, sortOrder: 0, isActive: false },
          { id: "q-active", question: "Do you hold an active RN license?", questionType: "yes_no", isRequired: true, sortOrder: 1, isActive: true },
        ]}
      />
    );
    expect(screen.getByText(/1\. Do you hold an active RN license\?/)).toBeInTheDocument();
    expect(screen.queryByText(/Old question/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit Screening Questions" }));
    expect(onEditField).toHaveBeenLastCalledWith("screeningQuestions");
  });

  it("seeds a blank question when empty, shows existing questions when present, and saves updates", () => {
    const onUpdate = vi.fn();
    const job: JobRequisitionInput = { sourceType: "Internal", professionId: "profession-a", employmentType: "W2" };
    const ui = defaultJobFormUiState();
    const { rerender } = render(
      <JobReviewEditModal
        open
        field="screeningQuestions"
        job={job}
        ui={ui}
        screeningQuestions={[]}
        brandStyle={{}}
        professions={[]}
        employmentTypes={["W2"]}
        sourceTypes={["Internal"]}
        employerOfRecordOptions={[]}
        onOpenChange={vi.fn()}
        onUpdate={onUpdate}
      />
    );

    const textarea = screen.getByPlaceholderText("Do you have at least 2 years of outpatient experience?");
    fireEvent.change(textarea, { target: { value: "Can you start within 2 weeks?" } });
    fireEvent.click(screen.getByRole("button", { name: "Update" }));

    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        screeningQuestions: [
          expect.objectContaining({ question: "Can you start within 2 weeks?", isActive: true, sortOrder: 0 }),
        ],
      })
    );

    rerender(
      <JobReviewEditModal
        open
        field="screeningQuestions"
        job={job}
        ui={ui}
        screeningQuestions={[
          { id: "q-1", question: "Existing question 1", questionType: "yes_no", isRequired: true, sortOrder: 0, isActive: true },
        ]}
        brandStyle={{}}
        professions={[]}
        employmentTypes={["W2"]}
        sourceTypes={["Internal"]}
        employerOfRecordOptions={[]}
        onOpenChange={vi.fn()}
        onUpdate={onUpdate}
      />
    );

    expect(screen.getByDisplayValue("Existing question 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add question" }));
    const textareas = screen.getAllByPlaceholderText("Do you have at least 2 years of outpatient experience?");
    expect(textareas).toHaveLength(2);
    fireEvent.change(textareas[1], { target: { value: "Added question 2" } });
    fireEvent.click(screen.getByRole("button", { name: "Update" }));

    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        screeningQuestions: [
          expect.objectContaining({ id: "q-1", question: "Existing question 1", sortOrder: 0 }),
          expect.objectContaining({ question: "Added question 2", sortOrder: 1 }),
        ],
      })
    );
  });
});

describe("workflow banner layout", () => {
  it("prevents flex-column collapse and renders a fixed-width searchable workflow dropdown", () => {
    const onOverrideWorkflow = vi.fn();
    const onResetToAutomatic = vi.fn();
    const { container } = render(
      <JobFormWorkflowBanner
        workflowWarning=""
        mappingLink="/admin_recruiter/dashboard/onboarding-flows?tab=mappings"
        canManageWorkflows
        publishedWorkflows={[
          { id: "flow-1", name: "RN Onboarding" },
          { id: "flow-2", name: "Zipstaff W2 workflow" },
        ]}
        onOverrideWorkflow={onOverrideWorkflow}
        onResetToAutomatic={onResetToAutomatic}
      />
    );
    const banner = container.firstElementChild;
    expect(banner).toHaveClass("shrink-0", "overflow-hidden");
    const trigger = screen.getByLabelText("Override assigned workflow");
    expect(trigger).toBeInTheDocument();
    expect(trigger.parentElement).toHaveClass("max-w-[400px]");

    fireEvent.click(trigger);
    const searchInput = screen.getByPlaceholderText("Search workflows...");
    expect(searchInput).toBeInTheDocument();
    const listbox = screen.getByRole("listbox");
    expect(listbox).toHaveClass("job-form-scroll", "max-h-56", "overflow-y-auto");

    fireEvent.change(searchInput, { target: { value: "Zipstaff" } });
    expect(screen.queryByRole("option", { name: "RN Onboarding" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: "Zipstaff W2 workflow" }));
    expect(onOverrideWorkflow).toHaveBeenCalledWith("flow-2");
  });
});
