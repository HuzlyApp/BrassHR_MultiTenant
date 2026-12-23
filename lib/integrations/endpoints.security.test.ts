import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { JobValidationError } from "@/lib/jobs/types";
import { requireInboundApiAuth } from "./auth";
import { createInboundJob, searchInboundJob } from "./jobs";
import { searchInboundApplicant, uploadInboundApplicantResume } from "./applicants";
import { POST as createJob } from "@/app/api/v1/jobs/route";
import { GET as searchJob } from "@/app/api/v1/jobs/search/route";
import { GET as searchApplicant } from "@/app/api/v1/applicants/search/route";
import { POST as uploadResume } from "@/app/api/v1/applicants/resume/route";
vi.mock("./auth", () => ({ requireInboundApiAuth: vi.fn(), auditInboundApiCall: vi.fn() }));
vi.mock("./jobs", () => ({ createInboundJob: vi.fn(), searchInboundJob: vi.fn() }));
const edition = vi.hoisted(() => ({ smb: false }));
vi.mock("@/lib/tenant/smb-gating", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tenant/smb-gating")>()),
  isSmbTenant: async () => edition.smb,
}));
vi.mock("./applicants", () => ({
  INBOUND_RESUME_SYNC_BUDGET_MS: 4500,
  searchInboundApplicant: vi.fn(),
  uploadInboundApplicantResume: vi.fn(),
  preflightInboundResumeUpload: vi.fn(async () => ({ linkedJobId: null, workLocation: null })),
  raceInboundResumeUpload: vi.fn(async (upload: Promise<unknown>) => ({
    status: "completed",
    result: await upload,
  })),
}));
const auth = { tenantId: "tenant-a", createdByUserId: "user-a", supabase: {} };
beforeEach(() => {
  vi.resetAllMocks();
  edition.smb = false;
  vi.mocked(requireInboundApiAuth).mockResolvedValue(auth as never);
});
describe("inbound route security", () => {
  it("passes multipart name fallbacks and keeps the authenticated tenant", async () => {
    vi.mocked(uploadInboundApplicantResume).mockResolvedValue({ applicant_id: "applicant-a", full_name: "Chandra G.", email: "chandra@example.com", phone: null, created: true, application_id: null, linked_job_id: null, resume_document_id: null });
    const body = new FormData();
    body.set("file", new File(["resume"], "resume.docx", { type: "application/octet-stream" }));
    body.set("first_name", "Chandra");
    body.set("last_name", "G.");
    body.set("full_name", "Chandra G.");
    body.set("tenantId", "tenant-b");
    body.set("external_req_id", "190884");
    const response = await uploadResume(new NextRequest("https://example.com/api/v1/applicants/resume", { method: "POST", body }));
    expect(response.status).toBe(201);
    expect(uploadInboundApplicantResume).toHaveBeenCalledWith({}, expect.objectContaining({ firstName: "Chandra", lastName: "G.", fullName: "Chandra G.", tenantId: "tenant-a", externalReqId: "190884" }));
  });
  it("BUG-519 returns an actionable 409 for ambiguous phone searches", async () => {
    vi.mocked(searchInboundApplicant).mockRejectedValue(new JobValidationError("Multiple applicants may match this phone number. Search by email instead.", {phone:"Use email"}, "CONFLICT"));
    const response = await searchApplicant(new NextRequest("https://qa.test/api/v1/applicants/search?phone=9195550183"));
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatchObject({code:"CONFLICT",message:expect.stringContaining("Search by email")});
  });
  it("BUG-519 preserves the same conflict when resume identity matching is ambiguous", async () => {
    vi.mocked(uploadInboundApplicantResume).mockRejectedValue(new JobValidationError("Multiple applicants may match this phone number. Search by email instead.", {phone:"Use email"}, "CONFLICT"));
    const form = new FormData(); form.append("file",new File(["synthetic"],"qa.pdf",{type:"application/pdf"}));
    const response = await uploadResume(new NextRequest("https://qa.test/api/v1/applicants/resume",{method:"POST",body:form}));
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("CONFLICT");
  });
  it("names invalid fields using the public request names", async () => {
    vi.mocked(createInboundJob).mockRejectedValue(new JobValidationError("Validation failed", {
      employmentType: "Invalid value", externalRequisitionId: "Required", sourceJobTitle: "Required", suggestedPayRate: "Invalid value",
    }));
    const response = await createJob(new NextRequest("https://example.com/api/v1/jobs", {
      method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" }, body: "{}",
    }));
    expect(response.status).toBe(400);
    expect((await response.json()).error.details.map((item: { field: string }) => item.field)).toEqual([
      "employment_type", "external_req_id", "source_job_title", "pay_rate",
    ]);
  });
  it.each(["text/plain", "text/plain; charset=utf-8", ""])("rejects JSON sent with unsupported content type %s before any write", async (type) => {
    const response = await createJob(new NextRequest("https://example.com/api/v1/jobs", {
      method: "POST", headers: { "Content-Type": type }, body: "{}",
    }));
    expect(response.status).toBe(415);
    expect(createInboundJob).not.toHaveBeenCalled();
  });
  it.each([401, 403, 429, 503])("stops every data endpoint when authorization returns %s", async (status) => {
    vi.mocked(requireInboundApiAuth).mockResolvedValue(NextResponse.json({}, { status }));
    for (const handler of [createJob, searchJob, searchApplicant, uploadResume]) {
      expect((await handler(new NextRequest("https://example.com/api/v1/test"))).status).toBe(status);
    }
    for (const service of [createInboundJob, searchInboundJob, searchInboundApplicant, uploadInboundApplicantResume]) expect(service).not.toHaveBeenCalled();
  });
  it("passes the key tenant to both search services", async () => {
    vi.mocked(searchInboundJob).mockResolvedValue(null);
    vi.mocked(searchInboundApplicant).mockResolvedValue(null);
    await searchJob(new NextRequest("https://example.com/api/v1/jobs/search?id=foreign-job"));
    await searchApplicant(new NextRequest("https://example.com/api/v1/applicants/search?email=foreign@example.com"));
    expect(searchInboundJob).toHaveBeenCalledWith({}, "tenant-a", expect.any(URLSearchParams));
    expect(searchInboundApplicant).toHaveBeenCalledWith({}, "tenant-a", expect.any(URLSearchParams));
  });
  it("ignores caller tenant and actor fields on writes", async () => {
    vi.mocked(createInboundJob).mockResolvedValue({ id: "job", title: "test", status: "draft", external_req_id: null, created: true });
    const response = await createJob(new NextRequest("https://example.com/api/v1/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tenantId: "tenant-b", actorUserId: "attacker" }) }));
    expect(response.status).toBe(201);
    expect(createInboundJob).toHaveBeenCalledWith({}, expect.objectContaining({ tenantId: "tenant-a", actorUserId: "user-a" }));
  });
  it("hides internal job creation errors", async () => {
    vi.mocked(createInboundJob).mockRejectedValue(new Error("internal credential details"));
    const response = await createJob(new NextRequest("https://example.com/api/v1/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }));
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("internal credential details");
  });
  it("refuses MSP-sourced jobs for SMB tenants before any write", async () => {
    edition.smb = true;
    const response = await createJob(new NextRequest("https://example.com/api/v1/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source_type: "MSP", msp_name: "Acme MSP" }) }));
    expect(response.status).toBe(403);
    expect(createInboundJob).not.toHaveBeenCalled();
  });
  it("forces SMB inbound jobs to Internal", async () => {
    edition.smb = true;
    vi.mocked(createInboundJob).mockResolvedValue({ id: "job", title: "test", status: "draft", external_req_id: null, created: true });
    const response = await createJob(new NextRequest("https://example.com/api/v1/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "RN" }) }));
    expect(response.status).toBe(201);
    expect(createInboundJob).toHaveBeenCalledWith({}, expect.objectContaining({ body: expect.objectContaining({ source_type: "Internal", placement_type: "Internal" }) }));
  });
  it.each(["null", "[]", "bad json"])("rejects malformed job bodies: %s", async (body) => {
    expect((await createJob(new NextRequest("https://example.com/api/v1/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body }))).status).toBe(400);
    expect(createInboundJob).not.toHaveBeenCalled();
  });
});
