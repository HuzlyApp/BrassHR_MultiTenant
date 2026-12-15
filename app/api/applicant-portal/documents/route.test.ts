import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const state = vi.hoisted(() => ({ role: "Worker", status: "under_review", storageError: false, filters: [] as unknown[][], events: [] as string[] }));
vi.mock("@/lib/applicant-portal/request", () => ({ requireApprovedApplicant: async () => ({
  applicant: { id: "person", tenant_id: "tenant-a" }, user: { id: "user" }, supabase: {
    storage: { from: () => ({ remove: async () => { state.events.push("storage"); return { error: state.storageError ? new Error("Storage unavailable") : null }; } }) },
    from: () => { const query = { select: () => query, delete: () => { state.events.push("database"); return query; },
      eq: (...args: unknown[]) => { state.filters.push(args); return query; },
      maybeSingle: async () => ({ data: { file_url: "portal/person/other/file.pdf" }, error: null }),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ error: null }).then(resolve) }; return query; },
  },
}) }));
vi.mock("@/lib/applicant-portal/worker-document-service", () => ({
  documentUploaderRoleDisplay: (role: string) => role,
  listWorkerDocumentsForApplicant: async () => [{ id: "doc", source: "portal", uploadedByRoleLabel: state.role, status: state.status }],
}));
import { DELETE } from "./route";
const request = () => new NextRequest("http://localhost/api/applicant-portal/documents?source=portal&id=doc", { method: "DELETE" });
describe("withdraw own document", () => {
  beforeEach(() => { state.role = "Worker"; state.status = "under_review"; state.storageError = false; state.filters = []; state.events = []; });
  it("revokes the object before deleting the tenant and worker scoped record", async () => {
    expect((await DELETE(request())).status).toBe(200);
    expect(state.events).toEqual(["storage", "database"]);
    expect(state.filters).toContainEqual(["tenant_id", "tenant-a"]);
    expect(state.filters).toContainEqual(["worker_id", "person"]);
  });
  it.each(["Admin", "approved", "signed"])("protects %s documents", async (value) => {
    if (value === "Admin") state.role = value; else state.status = value;
    expect((await DELETE(request())).status).toBe(403);
    expect(state.events).toEqual([]);
  });
  it("keeps the record when storage removal fails", async () => {
    state.storageError = true;
    expect((await DELETE(request())).status).toBe(500);
    expect(state.events).toEqual(["storage"]);
  });
});
