import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";

const workerId = "11111111-1111-4111-8111-111111111111";
const mocks = vi.hoisted(() => ({ audit: vi.fn(), sign: vi.fn(), allowed: true, sensitive: true, locked: false, found: true, fileFound: true, filters: [] as unknown[], sources: [] as string[] }));
vi.mock("@/lib/audit/activity-log", () => ({ writeActivityLog: mocks.audit }));
vi.mock("@/lib/auth/api-session", () => ({ requireApiSession: async () => ({ role: "Admin", userId: "carl", authUser: { id: "carl" } }) }));
vi.mock("@/lib/auth/app-role", () => ({ isStaffRole: () => true }));
vi.mock("@/lib/auth/worker-record-access", () => ({ canAccessWorkerRecord: async () => mocks.allowed, canAccessWorkerSensitiveData: () => mocks.sensitive }));
vi.mock("@/lib/email-templates/resolve-effective-tenant", () => ({ resolveEffectiveAdminTenantId: async () => "tenant-a" }));
vi.mock("@/lib/onboarding/application-document-access", () => ({ isApplicationDocumentAccessLocked: async () => mocks.locked }));
vi.mock("@/lib/supabase-env", () => ({ getSupabaseUrl: () => "https://qa.invalid" }));
vi.mock("@/lib/supabase/resolve-storage-accessible-url", () => ({ resolveStorageFile: mocks.sign }));
vi.mock("@/lib/applicant-portal/upload", () => ({ createSignedPortalFileUrl: mocks.sign }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ from: (table: string) => {
  mocks.sources.push(table);
  const query = {
    select: (columns: string) => {
      const schema: Record<string, string[]> = {
        worker_credentials: ["storage_path", "document_url", "license_name", "original_file_name"],
        worker_portal_documents: ["storage_path", "file_url", "title", "original_file_name"],
        worker_submitted_documents: ["file_url", "original_file_name"],
      };
      if (schema[table]) for (const column of columns.split(",").map(column => column.trim())) {
        if (!schema[table].includes(column)) throw new Error(`Column does not exist: ${table}.${column}`);
      }
      return query;
    }, order: () => query, limit: () => query,
    eq: (column: string, value: unknown) => { mocks.filters.push([table, column, value]); return query; },
    is: () => query,
    maybeSingle: async () => ({ error: null, data: table === "worker"
      ? mocks.found ? { id: workerId, tenant_id: "tenant-a", user_id: "candidate" } : null
      : table === "job_applications" ? null
      : mocks.fileFound ? { storage_path: "private/path.pdf", file_url: "private/path.pdf", original_file_name: "resume-A.pdf", document_url: "private/path.pdf", resume_path: "private/path.pdf" } : null }),
  };
  return query;
} }) }));

beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "mock-only");
  Object.assign(mocks, { allowed: true, sensitive: true, locked: false, found: true, fileFound: true, filters: [], sources: [] });
  mocks.sign.mockResolvedValue({ kind: "blob", blob: new Blob(["private content"], { type: "application/pdf" }), contentType: "application/pdf", fileName: "resume-A.pdf" });
});
afterEach(() => vi.unstubAllEnvs());
const request = (source: string, extra: Record<string, string> = {}) => GET(new NextRequest(`https://qa.invalid/api/admin/worker-account-files?${new URLSearchParams({ workerId, source, redirect: "true", id: source === "legacy" ? "document_url" : "document-id", ...extra })}`));

describe("BUG-410 authorized document access auditing", () => {
  it("preserves an existing external legacy link after reauthorization without fetching it server-side", async () => {
    mocks.sign.mockResolvedValue({ kind: "external", url: "https://legacy.example.invalid/document.pdf" });
    const response = await request("legacy");
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://legacy.example.invalid/document.pdf");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(mocks.audit).toHaveBeenCalledOnce();
  });
  it("returns a revocable application link, then refuses that same link after deletion", async () => {
    const response = await request("profession", { redirect: "false" });
    const { url } = await response.json();
    expect(url).toMatch(/^\/api\/admin\/worker-account-files\?/);
    expect(url).not.toContain("token=");
    const fileRequest = () => GET(new NextRequest(`https://qa.invalid${url}`));
    expect((await fileRequest()).status).toBe(200);
    mocks.fileFound = false;
    expect((await fileRequest()).status).toBe(404);
  });
  it("sends privacy and download headers on the file bytes", async () => {
    const response = await request("profession");
    expect(await response.text()).toBe("private content");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="resume-A.pdf"/);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  it.each(["profession", "required", "resume", "legacy", "credential", "license", "portal"])("audits a successful %s access with tenant, actor and document identity", async source => {
    const response = await request(source);
    expect(response.status).toBe(200);
    expect(mocks.audit).toHaveBeenCalledOnce();
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ actorUserId: "carl", tenantId: "tenant-a", entityId: workerId, action: "worker.document.download_link", metadata: expect.objectContaining({ source, document_id: source === "legacy" ? "document_url" : "document-id" }) }));
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain("secret");
    for (const table of mocks.sources.filter(table => table !== "job_applications")) {
      expect(mocks.filters).toContainEqual([table, "tenant_id", "tenant-a"]);
      if (table !== "worker") expect(mocks.filters).toContainEqual([table, "worker_id", workerId]);
    }
  });
  it("records a preview only when requested and redirects without caching the private link", async () => {
    const response = await request("profession", { action: "view", redirect: "true" });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "worker.document.view", metadata: expect.objectContaining({ file_name: "resume-A.pdf" }) }));
    expect(mocks.sign).toHaveBeenCalledWith(expect.anything(), "private/path.pdf", { downloadFileName: "resume-A.pdf" });
  });
  it("requests download disposition using the stored original filename", async () => {
    expect((await request("profession", { redirect: "true" })).status).toBe(200);
    expect(mocks.sign).toHaveBeenCalledWith(expect.anything(), "private/path.pdf", { downloadFileName: "resume-A.pdf" });
  });
  it.each(["allowed", "sensitive", "found", "fileFound"] as const)("does not audit or sign rejected access (%s)", async flag => {
    mocks[flag] = false;
    expect((await request("profession")).status).toBe(flag === "found" || flag === "fileFound" ? 404 : 403);
    expect(mocks.sign).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("does not sign or audit documents from a closed application", async () => {
    mocks.locked = true;
    expect((await request("profession")).status).toBe(403);
    expect(mocks.sign).not.toHaveBeenCalled(); expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("rejects arbitrary legacy column names", async () => {
    expect((await request("legacy", { id: "tenant_id" })).status).toBe(400);
    expect(mocks.sign).not.toHaveBeenCalled(); expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("rejects unsupported actions", async () => {
    expect((await request("profession", { action: "delete" })).status).toBe(400);
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("does not create a successful access entry when link generation fails", async () => {
    mocks.sign.mockResolvedValue(null);
    expect((await request("profession")).status).toBe(404);
    expect(mocks.audit).not.toHaveBeenCalled();
  });
});

 describe("candidate assessment PDF access", () => {
  const assessmentRequest = () => GET(new NextRequest(`https://qa.invalid/api/admin/candidates/account-files?workerId=${workerId}&source=portal&id=document-id&action=view&redirect=true`));
  it("permits assessment-only staff viewing with a tenant-scoped document type filter", async () => {
    mocks.sensitive = false;
    const response = await assessmentRequest();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toMatch(/^inline;/);
    expect(mocks.filters).toContainEqual(["worker_portal_documents", "document_type", "skill_assessment"]);
    expect(mocks.filters).toContainEqual(["worker_portal_documents", "tenant_id", "tenant-a"]);
  });
  it("cannot resolve a document outside the assessment query", async () => {
    mocks.sensitive = false;
    mocks.fileFound = false;
    expect((await assessmentRequest()).status).toBe(404);
    expect(mocks.sign).not.toHaveBeenCalled();
  });
  it("still rejects a worker from another tenant", async () => {
    mocks.sensitive = false;
    mocks.allowed = false;
    expect((await assessmentRequest()).status).toBe(403);
    expect(mocks.sign).not.toHaveBeenCalled();
  });
});