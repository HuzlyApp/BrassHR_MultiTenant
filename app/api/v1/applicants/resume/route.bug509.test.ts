import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { JobValidationError } from "@/lib/jobs/types";

const afterMock = vi.fn((task: () => Promise<void>) => {
  void task();
});

vi.mock("next/server", async () => {
  const actual = await vi.importActual<typeof import("next/server")>("next/server");
  return {
    ...actual,
    after: (task: () => Promise<void>) => afterMock(task),
  };
});

const requireInboundApiAuth = vi.fn();
const auditInboundApiCall = vi.fn();
const preflightInboundResumeUpload = vi.fn();
const uploadInboundApplicantResume = vi.fn();
const raceInboundResumeUpload = vi.fn();

vi.mock("@/lib/integrations/auth", () => ({
  requireInboundApiAuth: (...args: unknown[]) => requireInboundApiAuth(...args),
  auditInboundApiCall: (...args: unknown[]) => auditInboundApiCall(...args),
}));

vi.mock("@/lib/integrations/applicants", () => ({
  INBOUND_RESUME_SYNC_BUDGET_MS: 4500,
  preflightInboundResumeUpload: (...args: unknown[]) => preflightInboundResumeUpload(...args),
  uploadInboundApplicantResume: (...args: unknown[]) => uploadInboundApplicantResume(...args),
  raceInboundResumeUpload: (...args: unknown[]) => raceInboundResumeUpload(...args),
}));

import { POST } from "./route";

const auth = { tenantId: "tenant-a", createdByUserId: "user-a", supabase: {} };

function resumeRequest(file = new File(["%PDF Jane"], "qa.pdf", { type: "application/pdf" })) {
  const form = new FormData();
  form.append("file", file);
  form.append("job_id", "11111111-1111-4111-8111-111111111111");
  return new NextRequest("https://qa.test/api/v1/applicants/resume", {
    method: "POST",
    body: form,
  });
}

describe("POST /api/v1/applicants/resume (BUG-509)", () => {
  afterEach(() => vi.restoreAllMocks());
  beforeEach(() => {
    vi.clearAllMocks();
    requireInboundApiAuth.mockResolvedValue(auth);
    preflightInboundResumeUpload.mockResolvedValue({
      linkedJobId: "11111111-1111-4111-8111-111111111111",
      workLocation: null,
    });
    uploadInboundApplicantResume.mockReturnValue(new Promise(() => {}));
  });

  it.each([
    [0, 0, 4500],
    [500, 2000, 2000],
    [4000, 1000, 0],
  ])("counts auth %ims and preflight %ims against the response budget", async (authMs, preflightMs, remainingMs) => {
    let now = 10000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    requireInboundApiAuth.mockImplementationOnce(async () => { now += authMs; return auth; });
    preflightInboundResumeUpload.mockImplementationOnce(async () => {
      now += preflightMs;
      return { linkedJobId: "11111111-1111-4111-8111-111111111111", workLocation: null };
    });
    raceInboundResumeUpload.mockResolvedValue({ status: "completed", result: { created: false } });
    expect((await POST(resumeRequest())).status).toBe(200);
    expect(raceInboundResumeUpload).toHaveBeenCalledWith(expect.any(Promise), expect.objectContaining({ budgetMs: remainingMs }));
  });

  it("fails fast on unknown jobs before starting upload work", async () => {
    preflightInboundResumeUpload.mockRejectedValue(
      new JobValidationError("Job not found for job_id", {}, "NOT_FOUND")
    );
    const response = await POST(resumeRequest());
    expect(response.status).toBe(404);
    expect(uploadInboundApplicantResume).not.toHaveBeenCalled();
    expect(raceInboundResumeUpload).not.toHaveBeenCalled();
  });

  it("returns 201 when create finishes inside the sync budget", async () => {
    const result = {
      applicant_id: "applicant-a",
      email: "jane@example.com",
      phone: null,
      full_name: "Jane Doe",
      resume_document_id: null,
      linked_job_id: "11111111-1111-4111-8111-111111111111",
      application_id: "app-a",
      created: true,
    };
    raceInboundResumeUpload.mockResolvedValue({ status: "completed", result });

    const response = await POST(resumeRequest());
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual(result);
    expect(afterMock).not.toHaveBeenCalled();
  });

  it("returns 202 and schedules background continuation when the sync budget elapses", async () => {
    const continuation = Promise.resolve({
      applicant_id: "applicant-b",
      email: "jane@example.com",
      phone: null,
      full_name: "Jane Doe",
      resume_document_id: null,
      linked_job_id: "11111111-1111-4111-8111-111111111111",
      application_id: "app-b",
      created: true,
    });
    raceInboundResumeUpload.mockResolvedValue({
      status: "accepted",
      accepted: {
        status: "accepted",
        request_id: "req-1",
        linked_job_id: "11111111-1111-4111-8111-111111111111",
        message: "Resume accepted for background processing",
      },
      continuation,
    });

    const response = await POST(resumeRequest());
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({
      status: "accepted",
      request_id: "req-1",
      linked_job_id: "11111111-1111-4111-8111-111111111111",
    });
    expect(afterMock).toHaveBeenCalledTimes(1);
    await continuation;
  });
});
