// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const authHeaders = vi.fn(async () => ({ Authorization: "Bearer test" }));
vi.mock("./ApplicantPortalProvider", () => ({
  useApplicantPortal: () => ({ sessionReady: true, authHeaders }),
}));
import { CandidateApplicationDetail } from "./CandidateApplicationDetail";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function setup(unavailableReason?: string) {
  const fetchMock = vi.fn(async (_url: string, options?: RequestInit) => ({
    ok: true,
    json: async () => options?.method === "POST" ? { resumeId: "new-resume" } : {
      summary: { fields: [{ label: "Name", value: "QA Candidate" }], references: [{ id: "ref-a", name: "QA Reference", email: "qa@example.invalid", phone: null }], answers: [{ id: "step-a", title: "Availability", fields: [{ label: "can relocate", value: "Yes" }] }] },
      applications: [{ requiredTasksUnavailableReason: unavailableReason, id: "app-1", jobTitle: "Registered Nurse", companyName: "Clinic", status: "interviewing", statusName: "Interview Scheduled", statusNote: "Interview booked", resume: { id: "old-resume", fileName: "old.pdf" } }],
      resumes: [{ id: "saved-1", originalFileName: "saved.pdf", parsingStatus: "completed" }],
    },
  }));
  vi.stubGlobal("fetch", fetchMock);
  const view = render(<CandidateApplicationDetail applicationId="app-1" tenant="clinic" />);
  return { fetchMock, ...view };
}

it("shows saved application fields, references and recorded answers read-only", async () => {
  const { fetchMock } = setup();
  await screen.findByText("QA Candidate");
  expect(screen.getByText("QA Reference")).toBeInTheDocument();
  expect(screen.getByText("can relocate")).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Read-only application information" }).querySelector("input, textarea, select")).toBeNull();
  expect(fetchMock).toHaveBeenCalledWith("/api/applicant-portal/applications/app-1/summary", expect.objectContaining({ headers: { Authorization: "Bearer test" } }));
});

it("offers required tasks for the selected application and shows a retryable failure", async () => {
  const {fetchMock} = setup();
  await screen.findByText("Registered Nurse");
  fetchMock.mockResolvedValueOnce({ok: false, json: async () => ({error: "Tasks unavailable. Try again."})} as never);
  fireEvent.click(screen.getByRole("button", {name: "Open required tasks"}));
  await screen.findByRole("alert");
  expect(fetchMock).toHaveBeenLastCalledWith("/api/applicant-portal/applications/app-1/continue?tenant=clinic", expect.objectContaining({method: "POST", headers: {Authorization: "Bearer test"}}));
  expect(screen.getByRole("button", {name: "Open required tasks"})).toBeEnabled();
});

it("shows the current stage and imports a saved resume for only the selected application", async () => {
  const { fetchMock } = setup();
  await screen.findByText("Registered Nurse");
  expect(screen.getByText("Interview Scheduled")).toBeInTheDocument();
  expect(screen.getByText("Interview booked")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Back to applications" }).getAttribute("href")).toContain("tenant=clinic");
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "saved-1" } });
  fireEvent.click(screen.getByRole("button", { name: "Update job resume" }));
  await screen.findByRole("status");
  const [url, options] = fetchMock.mock.calls.find(([, options]) => options?.method === "POST")!;
  expect(url).toBe("/api/applicant-portal/applications/app-1/resume");
  expect((options?.body as FormData).get("resumeId")).toBe("saved-1");
  expect((options?.body as FormData).has("file")).toBe(false);
});

it("uploads the replacement to the selected job and resets the file control after saving", async () => {
  const { fetchMock } = setup();
  await screen.findByText("Registered Nurse");
  const input = screen.getByLabelText("Upload a replacement resume") as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(["resume"], "replacement.pdf", { type: "application/pdf" })] } });
  fireEvent.click(screen.getByRole("button", { name: "Update job resume" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Resume updated for this application."));
  const [, options] = fetchMock.mock.calls.find(([, options]) => options?.method === "POST")!;
  expect((options?.body as FormData).get("file")).toBeInstanceOf(File);
  expect((options?.body as FormData).has("resumeId")).toBe(false);
  expect(screen.getByRole("button", { name: "Update job resume" })).toBeDisabled();
  expect(input.value).toBe("");
});

it("BUG-569/582 explains unavailable tasks and offers open jobs without entering a dead-end wizard", async () => {
 const {fetchMock} = setup("This job is no longer accepting applications. Contact the hiring team for help.");
 await screen.findByText("Registered Nurse"); expect(screen.getByRole("button", {name: "Open required tasks"})).toBeDisabled();
 expect(screen.getByRole("link", {name: "Browse open jobs"})).toHaveAttribute("href", "/jobs?tenant=clinic");
 expect(screen.getByText(/Contact the hiring team/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button", {name: "Open required tasks"})); expect(fetchMock.mock.calls.some(([, options]) => options?.method === "POST")).toBe(false);
});
