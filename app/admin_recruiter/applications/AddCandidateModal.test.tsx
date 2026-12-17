// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import AddCandidateModal from "./AddCandidateModal";
import { defaultTenantBranding } from "@/lib/tenant/tenant-branding";
const mocks = vi.hoisted(() => ({ fetch: vi.fn(), states: [] as Array<{code:string;name:string}> }));
vi.mock("@/lib/resume/put-signed-resume", () => ({ putResumeToSignedUrl: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/app/components/tenant/TenantBrandingContext", () => ({ useTenantBranding: () => defaultTenantBranding() }));
vi.mock("./ImportCandidatesModal", () => ({ default: () => null }));
vi.mock("./MatchAnalysisModelSelect", () => ({ useMatchAnalysisProvider: () => ["openai", vi.fn()] }));
vi.mock("@/app/components/BrandedSvgIcon", () => ({ default: () => null }));
vi.mock("@/app/components/BrandedUploadIcon", () => ({ default: () => null }));
vi.mock("@/lib/service-area/use-service-area-preview", () => ({ useServiceAreaPreview: () => ({ allowed: true, loading: false }) }));
vi.mock("@/lib/supabase-browser", () => ({ supabaseBrowser: { from: (table: string) => {
  const query = { select: () => query, eq: () => query, order: () => query, then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: table === "signup_us_states" ? mocks.states : [], error: null }).then(resolve) };
  return query;
} } }));
beforeEach(() => {
  mocks.states=[];
  mocks.fetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ parsed: null }) });
  vi.stubGlobal("fetch", mocks.fetch);
});
const files = () => [new File(["%PDF-1.7 resume"], "one.pdf", { type: "application/pdf" }), new File(["%PDF-1.7 resume"], "two.pdf", { type: "application/pdf" })];
afterEach(() => vi.restoreAllMocks());

it.each(["headers", "body"])("ends a job-location stall at %s and enables upload with the confirmed fallback worksite", async stage => {
  mocks.states = [{ code: "TX", name: "Texas" }];
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  const deadlines = vi.spyOn(AbortSignal, "timeout").mockImplementation(ms => timeout(ms === 15000 ? 30 : ms));
  let locationSignal: AbortSignal | undefined;
  mocks.fetch.mockImplementation(async (url: string, options: RequestInit) => {
    if (url.startsWith("/api/admin/jobs/")) {
      locationSignal = options.signal as AbortSignal;
      const stalled = () => new Promise((_resolve, reject) => locationSignal!.addEventListener("abort", () => reject(locationSignal!.reason), { once: true }));
      return stage === "headers" ? stalled() : { ok: true, json: stalled };
    }
    return { ok: true, json: async () => ({ qualityOk: true, parsed: { firstName: "Jane", lastName: "Doe", email: "jane@clinic.org", phone: "(919) 555-0183" } }) };
  });
  const { container } = render(<AddCandidateModal open jobId="job-a" jobLocation="Dallas, TX" onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Upload a single resume"), { target: { files: [files()[0]] } });
  expect(await screen.findByText("Could not load the job location. Confirm the work state and city below.")).toBeInTheDocument();
  expect(locationSignal?.aborted).toBe(true);
  expect(deadlines).toHaveBeenCalledWith(15000);
  expect(screen.queryByText(/Loading job location/)).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: "Upload", exact: true })).toBeEnabled());
});

it("cancels the previous job request when the selected job changes", async () => {
  const signals: AbortSignal[] = [];
  mocks.fetch.mockImplementation(async (_url: string, options: RequestInit) => {
    signals.push(options.signal as AbortSignal);
    return new Promise(() => {});
  });
  const { rerender, unmount } = render(<AddCandidateModal open jobId="job-a" onClose={vi.fn()} />);
  rerender(<AddCandidateModal open jobId="job-b" onClose={vi.fn()} />);
  expect(signals).toHaveLength(2);
  expect(signals[0].aborted).toBe(true);
  expect(signals[1].aborted).toBe(false);
  unmount();
  expect(signals[1].aborted).toBe(true);
});
describe("single-resume import", () => {
  it("explains that a resume is required before the empty form can be submitted", () => {
    render(<AddCandidateModal open onClose={vi.fn()} />);
    expect(screen.getByText(/résumé file or full résumé text is required/)).toBeInTheDocument();
    expect(screen.getByRole("button", {name: "Upload", exact: true})).toBeDisabled();
    expect(screen.getByRole("button", {name: "Upload", exact: true})).toHaveAttribute("aria-describedby", "candidate-upload-blocked");
  });
  it("shows the resume address separately, retains the job worksite and submits the reviewed preview", async () => {
    mocks.states=[{code:"TX",name:"Texas"}];
    mocks.fetch.mockImplementation(async (url:string) => ({ok:true,json:async()=>url.includes("/api/admin/jobs/")
      ? {job:{location:"Dallas, TX"}}
      : {qualityOk:true,parsed:{firstName:"Jane",lastName:"Doe",email:"jane@clinic.org",phone:"(919) 555-0183",city:"Austin",state:"TX",location:"Austin, TX",address1:"123 QA Street",address2:"",zip:"78701",skills:["ICU"]}}}));
    const {container}=render(<AddCandidateModal open jobId="job-a" onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Upload a single resume"),{target:{files:[files()[0]]}});
    expect(await screen.findByText("Candidate location from resume: Austin, TX")).toBeInTheDocument();
    expect(screen.getByText(/Candidate street\/postal address from resume: 123 QA Street, 78701/)).toBeInTheDocument();
    expect(screen.getByRole("button",{name:"Dallas"})).toBeInTheDocument();
    await waitFor(()=>expect(screen.getByRole("button",{name:"Upload",exact:true})).toBeEnabled());
    fireEvent.click(screen.getByRole("button",{name:"Upload",exact:true}));
    await waitFor(()=>expect(mocks.fetch).toHaveBeenCalledWith("/api/admin/add-candidate-from-resume",expect.anything()));
    const body=mocks.fetch.mock.calls.find(([url])=>url==="/api/admin/add-candidate-from-resume")![1].body as FormData;
    expect(body.get("workCity")).toBe("Dallas");
    expect(body.get("workState")).toBe("TX");
    expect(JSON.parse(String(body.get("reviewedResume")))).toMatchObject({address1:"123 QA Street",city:"Austin",skills:["ICU"]});
  });
  it("uploads an exact 5 MB resume directly and sends only its path to parse", async () => {
    mocks.fetch.mockImplementation(async (url: string) => ({ ok: true, json: async () => url.endsWith("/upload")
      ? { uploadUrl: "https://storage.example/signed", objectPath: "admin-candidate-uploads/tenant/staff/one.pdf" }
      : { parsed: { firstName: "Jane", lastName: "Doe", email: "jane@example.com" } } }));
    const { container } = render(<AddCandidateModal open jobId="job-a" onClose={vi.fn()} />);
    const exact = new Uint8Array(5 * 1024 * 1024);
    exact.set(new TextEncoder().encode("%PDF-1.7"));
    const file = new File([exact], "one.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByLabelText("Upload a single resume"), { target: { files: [file] } });
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledWith("/api/admin/add-candidate-from-resume/parse", expect.anything()));
    const call = mocks.fetch.mock.calls.find(([url]) => url.endsWith("/parse"));
    const form = call![1].body as FormData;
    expect(form.get("resume")).toBeNull();
    expect(form.get("resumeObjectPath")).toBe("admin-candidate-uploads/tenant/staff/one.pdf");
  });
  it("rejects a resume over 5 MB without a network request", async () => {
    const { container } = render(<AddCandidateModal open jobId="job-a" onClose={vi.fn()} />);
    const file = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "one.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByLabelText("Upload a single resume"), { target: { files: [file] } });
    expect(await screen.findByText("Max file size is 5 MB.")).toBeInTheDocument();
    expect(mocks.fetch.mock.calls.some(([url]) => url.startsWith("/api/admin/add-candidate-from-resume"))).toBe(false);
  });
  it("keeps Upload disabled when the parser supplies no required identity", async () => {
    const { container } = render(<AddCandidateModal open jobId="job-a" onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Upload a single resume"), { target: { files: [files()[0]] } });
    await screen.findByPlaceholderText("First name");
    expect(screen.getByRole("button", { name: "Upload", exact: true })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("First name is required");
  });
  it("shows parsed resume sections and the candidate's own location for review", async () => {
    mocks.fetch.mockResolvedValue({ ok: true, json: async () => ({ parsed: { firstName: "Jane", lastName: "Doe", email: "jane@example.com", phone: "", location: "Austin, TX", summary: "Registered nurse.", skills: ["ICU"], experience: [{ company: "Clinic", position: "RN", start_date: "2021", end_date: null, description: "Patient care" }], education: [{ institution: "University", degree: "BSN" }] } }) });
    const { container } = render(<AddCandidateModal open jobId="job-a" onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Upload a single resume"), { target: { files: [files()[0]] } });
    expect(await screen.findByText("Candidate location from resume: Austin, TX")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Parsed resume details"));
    expect(screen.getByText("Registered nurse.")).toBeVisible();
    expect(screen.getByText("Patient care")).toBeVisible();
    expect(screen.getByText(/BSN.*University/)).toBeVisible();
  });
  it("explains the specific name error blocking upload", async () => {
    const { container } = render(<AddCandidateModal open jobId="job-a" onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Upload a single resume"), { target: { files: [files()[0]] } });
    const firstName = await screen.findByPlaceholderText("First name");
    fireEvent.change(firstName, { target: { value: "Test" } });
    fireEvent.change(screen.getByPlaceholderText("Last name"), { target: { value: "Applicant2" } });
    expect(screen.getByRole("status")).toHaveTextContent("Last name cannot include numbers");
    expect(screen.getByRole("button", { name: "Upload", exact: true })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Upload", exact: true })).toHaveAttribute("aria-describedby", "candidate-upload-blocked");
  });
  it("rejects over-50-character names with a visible error instead of silently truncating", async () => {
    const { container } = render(<AddCandidateModal open jobId="job-a" onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Upload a single resume"), { target: { files: [files()[0]] } });
    const firstName = await screen.findByPlaceholderText("First name");
    fireEvent.change(firstName, { target: { value: "A".repeat(51) } });
    expect(screen.getByRole("status")).toHaveTextContent("First name must be 50 characters or fewer.");
    expect(screen.getAllByText("First name must be 50 characters or fewer.").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("button", { name: "Upload", exact: true })).toBeDisabled();
  });
  it("rejects multi-file drops without parsing the first resume", async () => {
    render(<AddCandidateModal open onClose={vi.fn()} />);
    const dropzone = screen.getByLabelText("Upload a single resume").closest(".border-dashed");
    fireEvent.drop(dropzone!, { dataTransfer: { files: files() } });
    expect(await screen.findByText(/Upload one resume at a time/)).toBeInTheDocument();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("accepts a single file and prevents multi-file picker selection", async () => {
    const { container } = render(<AddCandidateModal open onClose={vi.fn()} />);
    const input = screen.getByLabelText("Upload a single resume");
    expect(input).not.toHaveAttribute("multiple");
    fireEvent.change(input, { target: { files: [files()[0]] } });
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledWith("/api/admin/add-candidate-from-resume/parse", expect.objectContaining({ method: "POST" })));
  });
});

it("shows the review warning when AI parsing falls back to extracted identity", async () => {
  mocks.fetch.mockResolvedValue({ ok: true, json: async () => ({ qualityOk: false, warning: "AI parsing is temporarily unavailable. Review the extracted fields.", parsed: { firstName: "Jane", lastName: "Doe", email: "jane@example.com" } }) });
  const { container } = render(<AddCandidateModal open jobId="job-a" onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Upload a single resume"), { target: { files: [files()[0]] } });
  expect(await screen.findByText(/AI parsing is temporarily unavailable/)).toBeInTheDocument();
  expect(screen.getByPlaceholderText("First name")).toHaveValue("Jane");
});

it("submits the original nonempty resume with manual identity after parsing fails", async () => {
  mocks.states = [{ code: "TX", name: "Texas" }];
  const onSuccess = vi.fn();
  mocks.fetch.mockImplementation(async (url: string) => {
    if (url.startsWith("/api/admin/jobs/")) return { ok: true, json: async () => ({ job: { location: "Dallas, TX" } }) };
    if (url.endsWith("/parse")) return { ok: false, json: async () => ({ error: "Could not parse this resume", parsed: null }) };
    return { ok: true, json: async () => ({ candidateName: "Jane Doe" }) };
  });
  const { container } = render(<AddCandidateModal open jobId="job-a" onClose={vi.fn()} onSuccess={onSuccess} />);
  const resume = files()[0];
  fireEvent.change(screen.getByLabelText("Upload a single resume"), { target: { files: [resume] } });
  await screen.findByText("PARSE FAILED");
  for (const [placeholder, value] of [["First name", "Jane"], ["Last name", "Doe"], ["Email", "jane@clinic.org"], ["Phone", "(919) 555-0183"]]) {
    fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
  }
  await waitFor(() => expect(screen.getByRole("button", { name: "Upload", exact: true })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Upload", exact: true }));
  await waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
  const form = mocks.fetch.mock.calls.find(([url]) => url === "/api/admin/add-candidate-from-resume")![1].body as FormData;
  expect(form.get("resume")).toBe(resume);
  expect(form.get("firstName")).toBe("Jane");
  expect(form.get("lastName")).toBe("Doe");
  expect(form.get("email")).toBe("jane@clinic.org");
  expect(form.get("workCity")).toBe("Dallas");
  expect(form.get("reviewedResume")).toBeNull();
});
