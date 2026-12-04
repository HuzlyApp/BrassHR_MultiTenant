import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const state = vi.hoisted(() => ({ found: true, status: "pending", deleted: false, filters: [] as unknown[][] }));
vi.mock("@/lib/applicant-portal/request", () => ({ requireApprovedApplicant: async () => ({ applicant: { id: "worker-a", tenant_id: "tenant-a" }, supabase: {
  from: (table: string) => {
    const query: object = new Proxy({}, { get: (_, key) => key === "maybeSingle" ? async () => ({ data: state.found ? { id: "doc-a", status: state.status, storage_path: "scoped/file" } : null, error: null }) : key === "then" ? (resolve: (value: unknown) => void) => resolve({ error: null }) : (...args: unknown[]) => { if (key === "delete") state.deleted = true; state.filters.push([table, key, ...args]); return query; } });
    return query;
  }, storage: { from: () => ({ remove: async () => ({ error: null }) }) },
} }) }));
import { DELETE } from "./route";
it.each(["portal", "required"])("withdraws an owned pending %s document with tenant and worker scoping", async source => {
  state.found = true; state.status = "pending"; state.deleted = false; state.filters = [];
  const response = await DELETE(new NextRequest(`http://localhost/api/documents?source=${source}&id=doc-a`, { method: "DELETE" }));
  expect(response.status).toBe(200); expect(state.deleted).toBe(true);
  const table = source === "portal" ? "worker_portal_documents" : "worker_submitted_documents";
  expect(state.filters).toContainEqual([table, "eq", "worker_id", "worker-a"]);
  expect(state.filters).toContainEqual([table, "eq", "tenant_id", "tenant-a"]);
});
it.each(["reviewed", "missing"])("does not delete a %s document", async condition => {
  state.found = condition !== "missing"; state.status = "approved"; state.deleted = false;
  const response = await DELETE(new NextRequest("http://localhost/api/documents?source=portal&id=doc-a", { method: "DELETE" }));
  expect(response.status).toBe(condition === "missing" ? 404 : 409);
  expect(state.deleted).toBe(false);
});
