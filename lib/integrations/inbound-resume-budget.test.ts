import { describe, expect, it, vi } from "vitest";
import {
  INBOUND_RESUME_SYNC_BUDGET_MS,
  raceInboundResumeUpload,
  type InboundResumeResult,
} from "./applicants";

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const sampleResult: InboundResumeResult = {
  applicant_id: "applicant-a",
  email: "jane@example.com",
  phone: null,
  full_name: "Jane Doe",
  resume_document_id: null,
  linked_job_id: "job-a",
  application_id: "app-a",
  created: true,
};

describe("raceInboundResumeUpload (BUG-509)", () => {
  it("returns the completed create when it finishes inside the sync budget", async () => {
    const upload = delay(20).then(() => sampleResult);
    const outcome = await raceInboundResumeUpload(upload, {
      linkedJobId: "job-a",
      budgetMs: 200,
      requestId: "req-sync",
    });
    expect(outcome).toEqual({ status: "completed", result: sampleResult });
  });

  it("accepts with 202 payload when create exceeds the sync budget", async () => {
    let resolveUpload!: (value: InboundResumeResult) => void;
    const upload = new Promise<InboundResumeResult>((resolve) => {
      resolveUpload = resolve;
    });

    const outcomePromise = raceInboundResumeUpload(upload, {
      linkedJobId: "job-a",
      budgetMs: 30,
      requestId: "req-async",
    });

    const outcome = await outcomePromise;
    expect(outcome.status).toBe("accepted");
    if (outcome.status !== "accepted") throw new Error("expected accepted");
    expect(outcome.accepted).toEqual({
      status: "accepted",
      request_id: "req-async",
      linked_job_id: "job-a",
      message: "Resume accepted for background processing",
    });

    resolveUpload(sampleResult);
    await expect(outcome.continuation).resolves.toEqual(sampleResult);
  });

  it("uses the shared SLA budget by default", () => {
    expect(INBOUND_RESUME_SYNC_BUDGET_MS).toBe(4_500);
  });

  it("propagates sync failures instead of accepting", async () => {
    const upload = Promise.reject(new Error("boom"));
    await expect(
      raceInboundResumeUpload(upload, { linkedJobId: null, budgetMs: 200 })
    ).rejects.toThrow("boom");
  });
});
