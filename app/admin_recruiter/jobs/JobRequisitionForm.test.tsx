// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { defaultJobFormUiState } from "./job-form-shared";
import { writeJobRequisitionFormDraft } from "@/lib/jobs/job-requisition-form-draft";
const mocks = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), success: vi.fn(), fetch: vi.fn(), edition: "staffing" as "smb" | "staffing" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }) }));
vi.mock("react-hot-toast", () => ({ default: { success: mocks.success, error: vi.fn() } }));
vi.mock("@/lib/admin/hooks/use-staff-module-access", () => ({ useStaffModuleAccess: () => ({ canEdit: () => true, loading: false, edition: mocks.edition }) }));
vi.mock("./JobFormStepSetup", () => ({
  JobFormStepSetup: (props: { onMspSourcedByClientChange?: (value: boolean) => void }) => (
    <div>
      Job setup
      <button type="button" onClick={() => props.onMspSourcedByClientChange?.(false)}>
        MSP No
      </button>
    </div>
  ),
}));
vi.mock("./JobPostPreviewModal", () => ({ JobPostPreviewModal: () => null }));
vi.mock("./JobReviewEditModal", () => ({ JobReviewEditModal: () => null }));
vi.mock("./WorkflowChangeConfirmModal", () => ({ WorkflowChangeConfirmModal: () => null }));
vi.mock("./JobFormSteps", () => ({
  JobFormFooter: (props: { onSaveDraft: () => void; onNext: () => void; saving: boolean }) => <><button disabled={props.saving} onClick={props.onSaveDraft}>Save draft</button><button onClick={props.onNext}>Continue to Review</button></>,
  JobFormStepCompensation: () => null, JobFormStepDescription: () => null,
  JobFormStepMspDetails: () => null,
  JobFormStepRequisition: (props: { job?: { publicTitle?: string } }) => (
    <div>
      Job requisition
      <span data-testid="job-title">{props.job?.publicTitle ?? ""}</span>
    </div>
  ),
  JobFormStepReview: () => <div>Job review</div>, JobFormWorkflowBanner: (props: {workflowName?:string;onOverrideWorkflow:(id:string)=>void}) => <div>{props.workflowName}<button onClick={()=>props.onOverrideWorkflow("manual-flow")}>Override workflow</button></div>,
}));
import JobRequisitionForm from "./JobRequisitionForm";

beforeEach(() => {
  vi.clearAllMocks(); mocks.edition = "staffing"; sessionStorage.clear(); window.history.replaceState(null, "", "/admin_recruiter/jobs/new");
  mocks.fetch.mockImplementation(async (_url: string, init?: RequestInit) => Response.json(init?.method === "POST" ? { job: { id: "saved-job", updated_at: "2026-11-26T00:00:00Z" } } : { professions: [], specialties: [] }));
  vi.stubGlobal("fetch", mocks.fetch);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); sessionStorage.clear(); });

function reviewDraft() {
  window.history.replaceState(null, "", "/admin_recruiter/jobs/new?step=review");
  writeJobRequisitionFormDraft({
    jobId: null, step: "review", job: { sourceType: "Internal", publicTitle: "IT Support", publicDescription: "Support our team", professionId: "it", employmentType: "W2", location: "Charlotte, NC" },
    ui: defaultJobFormUiState(), mspSourcedByClient: false, mspPlacementType: null,
    referenceJobId: null, assignmentMode: "automatic", overrideWorkflowId: null,
    termsAccepted: false, screeningQuestions: [], confirmRoutingChange: false,
  });
}

it("does not treat an automatically stored empty draft as a reviewable job", async () => {
  reviewDraft();
  // Use the same persistence API as the form so the test is independent of its storage key.
  writeJobRequisitionFormDraft({jobId: null, step: "review", job: {sourceType: "Internal", employmentType: "" as never}, ui: defaultJobFormUiState(), mspSourcedByClient: false, mspPlacementType: null, referenceJobId: null, assignmentMode: "automatic", overrideWorkflowId: null, termsAccepted: false, screeningQuestions: [], confirmRoutingChange: false});
  render(<JobRequisitionForm />);
  await screen.findByText(/unsaved progress was not found/);
  expect(screen.getByText("Job setup")).toBeInTheDocument();
  expect(screen.queryByText("Job review")).not.toBeInTheDocument();
  expect(new URLSearchParams(window.location.search).get("step")).toBe("setup");
});

it("uses the full-width viewport-fitted layout on every step, with no centered column", () => {
  window.history.replaceState(null, "", "/admin_recruiter/jobs/new?step=description");
  writeJobRequisitionFormDraft({jobId:null,step:"description",job:{sourceType:"Internal",publicTitle:"QA-TEST Nurse",publicDescription:"Nursing care",employmentType:"W2",location:"Charlotte, NC"},ui:defaultJobFormUiState(),mspSourcedByClient:false,mspPlacementType:null,referenceJobId:null,assignmentMode:"automatic",overrideWorkflowId:null,termsAccepted:false,screeningQuestions:[],confirmRoutingChange:false});
  mocks.fetch.mockImplementation(() => new Promise(() => {}));
  const { container, unmount } = render(<JobRequisitionForm />);
  const heading = screen.getByRole("heading", { name: "Describe the job" });
  expect(heading.closest(".max-w-none")).toBeTruthy();
  expect(container.querySelector(".min-\\[700px\\]\\:overflow-hidden")).toBeTruthy();
  expect(container.querySelector(".job-form-scroll.min-\\[700px\\]\\:overflow-y-auto")).toBeTruthy();
  expect(container.querySelector(".min-\\[700px\\]\\:max-w-\\[760px\\]")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Continue to Review" }));
  const reviewHeading = screen.getByRole("heading", { name: "Review" });
  expect(reviewHeading.closest(".max-w-none")).toBeTruthy();
  expect(container.querySelector(".min-\\[700px\\]\\:overflow-hidden")).toBeTruthy();
  expect(container.querySelector(".job-form-scroll.min-\\[700px\\]\\:overflow-y-auto")).toBeTruthy();
  expect(container.querySelector(".min-\\[700px\\]\\:max-w-\\[760px\\]")).toBeNull();

  unmount();
  window.history.replaceState(null, "", "/admin_recruiter/jobs/new?step=requisition");
  writeJobRequisitionFormDraft({jobId:null,step:"requisition",job:{sourceType:"Internal",publicTitle:"QA-TEST Nurse",publicDescription:"Nursing care",employmentType:"W2",location:"Charlotte, NC"},ui:defaultJobFormUiState(),mspSourcedByClient:false,mspPlacementType:null,referenceJobId:null,assignmentMode:"automatic",overrideWorkflowId:null,termsAccepted:false,screeningQuestions:[],confirmRoutingChange:false});
  render(<JobRequisitionForm />);
  const container2 = screen.getByRole("heading", { name: "Create a job post" }).closest(".max-w-none");
  expect(container2).toBeTruthy();
  expect(document.querySelector(".min-\\[700px\\]\\:max-w-\\[760px\\]")).toBeNull();
  // Fields scroll inside the card; Back/Continue stay pinned below them.
  const scrollArea = document.querySelector(".job-form-scroll.min-\\[700px\\]\\:overflow-y-auto");
  expect(scrollArea).toBeTruthy();
  expect(scrollArea).toHaveClass("space-y-5");
  expect(scrollArea).not.toHaveClass("flex-col");
  expect(document.querySelector(".min-\\[700px\\]\\:overflow-hidden")).toBeTruthy();
});

it("continues to Review immediately while metadata requests remain pending", async () => {
  window.history.replaceState(null,"","/admin_recruiter/jobs/new?step=description");
  writeJobRequisitionFormDraft({jobId:null,step:"description",job:{sourceType:"Internal",publicTitle:"QA-TEST Nurse",publicDescription:"Nursing care",employmentType:"W2",location:"Charlotte, NC"},ui:defaultJobFormUiState(),mspSourcedByClient:false,mspPlacementType:null,referenceJobId:null,assignmentMode:"automatic",overrideWorkflowId:null,termsAccepted:false,screeningQuestions:[],confirmRoutingChange:false});
  mocks.fetch.mockImplementation(()=>new Promise(()=>{}));
  render(<JobRequisitionForm />);
  const callsBefore=mocks.fetch.mock.calls.length;
  fireEvent.click(screen.getByRole("button",{name:"Continue to Review"}));
  expect(screen.getByText("Job review")).toBeInTheDocument();
  expect(mocks.fetch.mock.calls).toHaveLength(callsBefore);
});

it("keeps a manual workflow selection when the superseded automatic preview arrives late", async () => {
  vi.useFakeTimers();
  window.history.replaceState(null,"","/admin_recruiter/jobs/new?step=requisition");
  writeJobRequisitionFormDraft({jobId:null,step:"requisition",job:{sourceType:"Internal",publicTitle:"QA-TEST Nurse",publicDescription:"Nursing care",employmentType:"W2",location:"Charlotte, NC"},ui:defaultJobFormUiState(),mspSourcedByClient:false,mspPlacementType:null,referenceJobId:null,assignmentMode:"automatic",overrideWorkflowId:null,termsAccepted:false,screeningQuestions:[],confirmRoutingChange:false});
  let resolvePreview!:(value:Response)=>void;
  mocks.fetch.mockImplementation((url:string)=>url.includes("workflow-preview") ? new Promise(resolve=>{resolvePreview=resolve;}) : Promise.resolve(Response.json({professions:[],specialties:[]})));
  await act(async()=>{render(<JobRequisitionForm />);});
  await act(async()=>{await vi.advanceTimersByTimeAsync(250);});
  expect(resolvePreview).toBeTypeOf("function");
  fireEvent.click(screen.getByRole("button",{name:"Override workflow"}));
  expect(screen.getByText("Manually assigned workflow")).toBeInTheDocument();
  await act(async()=>{resolvePreview(Response.json({match:{workflowId:"auto-flow",workflowName:"Stale automatic workflow"}}));});
  expect(screen.queryByText("Stale automatic workflow")).not.toBeInTheDocument();
  expect(screen.getByText("Manually assigned workflow")).toBeInTheDocument();
});

it("renders new-job setup while reference requests are pending", async () => {
  mocks.fetch.mockImplementation(() => new Promise(() => {}));
  render(<JobRequisitionForm />);
  expect(screen.getByText("Job setup")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
});

it("saves a restored draft, reports success, clears the draft and opens Jobs", async () => {
  reviewDraft(); render(<JobRequisitionForm />);
  await screen.findByText("Job review");
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  await waitFor(() => expect(mocks.success).toHaveBeenCalledWith("Job draft saved successfully."));
  expect(mocks.push).toHaveBeenCalledWith("/admin_recruiter/jobs");
  expect(sessionStorage.getItem("braasJobRequisitionFormInProgress")).toBeNull();
  expect(mocks.fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
});

it("shows server failure feedback and keeps the restored draft for recovery", async () => {
  mocks.fetch.mockImplementation(async (_url: string, init?: RequestInit) => Response.json(init?.method === "POST" ? { error: "Could not save this job" } : { professions: [], specialties: [] }, { status: init?.method === "POST" ? 503 : 200 }));
  reviewDraft(); render(<JobRequisitionForm />);
  await screen.findByText("Job review");
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  expect(await screen.findByText("Could not save this job")).toBeInTheDocument();
  expect(mocks.push).not.toHaveBeenCalled();
  expect(sessionStorage.getItem("braasJobRequisitionFormInProgress")).not.toBeNull();
});

it("shows a recoverable options error instead of crashing the wizard on incomplete data", async () => {
  mocks.fetch.mockResolvedValue(Response.json({}));
  render(<JobRequisitionForm />);
  expect(await screen.findByText("Job options are incomplete. Please reload this page and try again.")).toBeInTheDocument();
  expect(screen.getByText("Job setup")).toBeInTheDocument();
});

it("displays 'Job saved successfully.' when saving a closed job from Review", async () => {
  mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      return Response.json({
        job: { id: "job-closed-1", status: "closed", updated_at: "2026-11-26T00:00:00Z" },
      });
    }
    if (typeof url === "string" && url.includes("/api/admin/jobs/")) {
      return Response.json({
        job: { id: "job-closed-1", status: "closed", updated_at: "2026-11-26T00:00:00Z" },
      });
    }
    return Response.json({ professions: [], specialties: [] });
  });
  reviewDraft();
  render(<JobRequisitionForm jobId="job-closed-1" />);
  await screen.findByText("Job review");
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  await waitFor(() => expect(mocks.success).toHaveBeenCalledWith("Job saved successfully."));
});

it("continues from Setup to Requisition for a blank Internal job without bouncing back (BUG-524)", async () => {
  render(<JobRequisitionForm />);
  expect(screen.getByText("Job setup")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "MSP No" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await screen.findByText("Job requisition");
  expect(screen.queryByText(/unsaved progress was not found/i)).not.toBeInTheDocument();
  expect(new URLSearchParams(window.location.search).get("step")).toBe("requisition");
});

it("does not keep a prior reference job title when continuing Setup with no reference (BUG-524)", async () => {
  writeJobRequisitionFormDraft({
    jobId: null,
    step: "setup",
    job: {
      sourceType: "Internal",
      publicTitle: "QA-TEST Roundten November Edited",
      publicDescription: "Stale from last reference",
      employmentType: "W2",
      location: "Austin, TX",
    },
    ui: defaultJobFormUiState(),
    mspSourcedByClient: false,
    mspPlacementType: null,
    referenceJobId: null,
    assignmentMode: "automatic",
    overrideWorkflowId: null,
    termsAccepted: false,
    screeningQuestions: [],
    confirmRoutingChange: false,
  });
  render(<JobRequisitionForm />);
  await screen.findByText("Job setup");
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await screen.findByText("Job requisition");
  expect(screen.getByTestId("job-title")).toHaveTextContent("");
});

it("BUG-435 does not expose an editable empty form when a requested job is missing", async () => {
 mocks.fetch.mockImplementation(async (url: string) => url.includes("/api/admin/jobs/missing-job") ? Response.json({error: "Job not found."}, {status: 404}) : Response.json({professions: [], specialties: []}));
 render(<JobRequisitionForm jobId="missing-job" />);
 expect(await screen.findByRole("heading", {name: "Job unavailable"})).toBeInTheDocument();
 expect(screen.getByRole("alert")).toHaveTextContent("Job not found.");
 expect(screen.queryByText("Job requisition")).toBeNull(); expect(screen.queryByRole("button", {name: "Save draft"})).toBeNull();
 expect(screen.getByRole("link", {name: "Back to jobs"})).toBeInTheDocument();
});
it("BUG-583 keeps a direct compensation URL while the existing job is loaded", async () => {
 window.history.replaceState(null, "", "/admin_recruiter/jobs/job-a/edit?step=compensation");
 let release!: (response: Response) => void; const pending = new Promise<Response>(resolve => {release = resolve;});
 mocks.fetch.mockImplementation(async (url: string) => url === "/api/admin/jobs/job-a" ? pending : Response.json({professions: [], specialties: []}));
 render(<JobRequisitionForm jobId="job-a" />); expect(screen.getByRole("status")).toHaveTextContent("Loading the saved job");
 await act(async () => release(Response.json({job: {id: "job-a", public_title: "QA role", source_type: "Internal", employment_type: "W2", status: "open"}})));
 await screen.findByRole("heading", {name: "Compensation"}); expect(window.location.search).toBe("?step=compensation");
});

it("uses 'Create a Job' instead of 'Create Job Requisition' on SMB setup step", async () => {
  mocks.edition = "smb";
  render(<JobRequisitionForm />);
  expect(await screen.findByRole("heading", { name: "Create a Job" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Create Job Requisition" })).toBeNull();
});
