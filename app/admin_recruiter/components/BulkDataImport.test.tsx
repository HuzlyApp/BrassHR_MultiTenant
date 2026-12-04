// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BulkDataImport } from "./BulkDataImport";
vi.mock("@/lib/resume/put-signed-resume", () => ({ putResumeToSignedUrl: vi.fn(async () => undefined) }));
afterEach(() => vi.unstubAllGlobals());
it("imports candidate CSV rows into their selected jobs without requiring a file", async () => {
  const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ applicationId: "created" }) }));
  vi.stubGlobal("fetch", fetchMock);
  render(<BulkDataImport kind="candidates" jobId="default-job" />);
  const text = 'firstName,lastName,resumeText,jobId\nCarl,Jones,"Registered nurse with ten years of experience in patient care, clinical documentation, team training and nursing education.",specific-job';
  fireEvent.change(screen.getByLabelText("Choose resumes or CSV"), { target: { files: [{ name: "candidates.csv", text: async () => text }] } });
  await screen.findByText("Row 2: Carl Jones — Ready");
  fireEvent.click(screen.getByRole("button", { name: "Import ready items" }));
  await screen.findByText("Row 2: Carl Jones — Candidate added");
  const body = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as FormData;
  expect(body.get("jobId")).toBe("specific-job");
  expect(body.get("firstName")).toBe("Carl");
  expect(body.has("resumeObjectPath")).toBe(false);
});
it("previews CSV rows, imports unpublished drafts only after confirmation, and reports each result", async () => {
  const fetchMock = vi.fn(async (_url, init) => ({ ok: JSON.parse(init.body).job.publicTitle !== "Invalid", status: 400, json: async () => ({ error: "Invalid job" }) }));
  vi.stubGlobal("fetch", fetchMock);
  const done = vi.fn();
  render(<BulkDataImport kind="jobs" onSuccess={done} />);
  fireEvent.change(screen.getByLabelText("Choose CSV"), { target: { files: [{ name: "jobs.csv", text: async () => "publicTitle,profession,description\nNurse,Nursing,Registered nurse\nInvalid,Nursing,Description" }] } });
  await screen.findByText("Row 2: Nurse — Ready");
  expect(fetchMock).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Import ready items" }));
  await screen.findByText("Row 2: Nurse — Draft created");
  await screen.findByText("Row 3: Invalid — Invalid job");
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ action: "save_draft", job: { publicTitle: "Nurse", sourceType: "Internal", publicDescription: "Registered nurse" } });
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(screen.getByRole("button", { name: "Import ready items" })).toBeDisabled();
});
it("accepts multiple resumes and stages each through signed storage before adding candidates", async () => {
  const fetchMock = vi.fn(async (url) => ({ ok: true, json: async () => url.endsWith("/upload") ? { uploadUrl: "https://storage.example/upload", objectPath: "scoped/path" } : { applicationId: "created" } }));
  vi.stubGlobal("fetch", fetchMock);
  render(<BulkDataImport kind="candidates" jobId="job-a" />);
  fireEvent.change(screen.getByLabelText("Choose resumes or CSV"), { target: { files: [new File(["resume"], "a.pdf", { type: "application/pdf" }), new File(["resume"], "b.pdf", { type: "application/pdf" })] } });
  await screen.findByText("a.pdf — Ready");
  fireEvent.click(screen.getByRole("button", { name: "Import ready items" }));
  await screen.findByText("a.pdf — Candidate added");
  await screen.findByText("b.pdf — Candidate added");
  const creates = fetchMock.mock.calls.filter(([url]) => url === "/api/admin/add-candidate-from-resume");
  expect(creates).toHaveLength(2);
  for (const [, init] of creates as unknown as Array<[string, RequestInit]>) {
    expect((init.body as FormData).get("jobId")).toBe("job-a");
    expect((init.body as FormData).get("resumeObjectPath")).toBe("scoped/path");
  }
});
