import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  audit: vi.fn(), legacy: vi.fn(), required: vi.fn(), profession: vi.fn(), newProfession: vi.fn(), link: vi.fn(), meta: vi.fn(), access: vi.fn(),
}));
vi.mock("@/lib/audit/activity-log", () => ({writeActivityLog: mocks.audit}));
vi.mock("@/lib/professions/profession-documents", async original => ({
  ...await original<typeof import("@/lib/professions/profession-documents")>(), linkWorkerProfession: mocks.link,
}));
vi.mock("@/lib/security/rate-limit", () => ({enforceRateLimit: async () => null, getClientIp: () => "test"}));
vi.mock("@/lib/auth/api-session", () => ({requireApiSession: async () => ({role: "Admin", userId: "staff-a"})}));
vi.mock("@/lib/auth/app-role", () => ({isStaffRole: () => true}));
vi.mock("@/lib/auth/worker-record-access", () => ({canAccessWorkerRecord: mocks.access}));
vi.mock("@/lib/supabase-env", () => ({getSupabaseUrl: () => "https://qa.invalid"}));
vi.mock("@supabase/supabase-js", () => ({createClient: () => ({from: () => {
  const query = {select: () => query, eq: () => query, maybeSingle: async () => ({data: {id: workerId, tenant_id: "tenant-a", user_id: "candidate-a"}, error: null})};
  return query;
}})}));
vi.mock("@/lib/admin/staff-document-upload", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/admin/staff-document-upload")>(),
  resolveDocumentField: () => "document_url", sanitizeFileName: (name: string) => name,
  saveStaffLegacyDocumentUpload: mocks.legacy, saveStaffRequiredDocumentUpload: mocks.required,
  saveStaffProfessionDocumentUpload: mocks.profession, saveStaffProfessionDocumentMeta: mocks.meta,
  saveStaffNewProfessionDocumentUpload: mocks.newProfession,
}));
const workerId = "11111111-1111-4111-8111-111111111111";
beforeEach(() => {
  vi.resetAllMocks(); vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "mock-only"); mocks.access.mockResolvedValue(true);
  for (const save of [mocks.legacy, mocks.required, mocks.profession, mocks.meta]) save.mockResolvedValue({ok: true, path: "private-path", bucket: "private"});
  mocks.newProfession.mockResolvedValue({ok: true, path: "private-path", bucket: "private", professionDocumentId: "field-new"});
});
afterEach(() => vi.unstubAllEnvs());
async function request(kind: "legacy" | "required" | "profession" | "meta") {
  const form = new FormData(); form.set("workerId", workerId);
  if (kind !== "legacy") form.set("requiredDocumentId", "document-a");
  if (kind === "meta") { form.set("attachmentKind", "profession_meta"); form.set("issuedDate", "2026-01-01"); }
  else form.set("file", new File(["mock upload"], "test.pdf", {type: "application/pdf"}));
  if (kind === "profession") mocks.required.mockResolvedValue({ok: false, status: 404, error: "Not a required document"});
  return POST(new NextRequest("https://qa.invalid/api/admin/worker-attachment-upload", {method: "POST", body: form}));
}
describe("BUG-410 staff document audit", () => {
  it("BUG-457 creates and uploads through one authorized request and audits its exact field", async () => {
    const form = new FormData();
    form.set("workerId", workerId);
    form.set("professionId", workerId);
    form.set("attachmentKind", "new_profession_document");
    form.set("documentKind", "certificate");
    form.set("documentTitle", "QA certificate");
    form.set("file", new File(["mock upload"], "test.pdf", {type: "application/pdf"}));
    const response = await POST(new NextRequest("https://qa.invalid/api/admin/worker-attachment-upload", {method: "POST", body: form}));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({professionDocumentId: "field-new"});
    expect(mocks.newProfession).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      tenantId: "tenant-a", workerId, professionId: workerId,
      document: expect.objectContaining({name: "QA certificate", documentKind: "certificate"}),
    }));
    expect(mocks.link).toHaveBeenCalledOnce();
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({metadata: expect.objectContaining({document_id: "field-new"})}));
    expect(mocks.legacy).not.toHaveBeenCalled();
    expect(mocks.required).not.toHaveBeenCalled();
  });
  it.each(["legacy", "required", "profession", "meta"] as const)("records one authorized successful %s operation", async (kind) => {
    expect((await request(kind)).status).toBe(200);
    expect(mocks.audit).toHaveBeenCalledOnce();
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({tenantId: "tenant-a", actorUserId: "staff-a", entityId: workerId, action: kind === "meta" ? "worker.document.details_updated" : "worker.document.uploaded"}));
    expect(JSON.stringify(mocks.audit.mock.calls[0])).not.toContain("private-path");
    if (kind !== "meta") expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ metadata: expect.objectContaining({ file_name: "test.pdf" }) }));
  });
  it("does not record a successful upload for rejected files", async () => {
    mocks.legacy.mockResolvedValue({ok: false, status: 400, error: "Invalid file"});
    expect((await request("legacy")).status).toBe(400); expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("does not upload or audit when access is denied", async () => {
    mocks.access.mockResolvedValue(false);
    expect((await request("required")).status).toBe(403);
    expect(mocks.required).not.toHaveBeenCalled(); expect(mocks.audit).not.toHaveBeenCalled();
  });
});
