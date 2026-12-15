import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const state = vi.hoisted(() => ({ filters: [] as unknown[][], download: vi.fn() }));
vi.mock("@/lib/applicant-portal/request", () => ({ requireApprovedApplicant: async () => ({ applicant: { id: "person", tenant_id: "tenant-a" }, supabase: {
  from: () => { const query = { select: () => query, order: () => query, limit: () => query, eq: (...args: unknown[]) => { state.filters.push(args); return query; },
    maybeSingle: async () => ({ data: { storage_path: "portal/person/other/file.pdf", original_file_name: 'report"\r\n.pdf' }, error: null }) }; return query; },
  storage: { from: () => ({ download: state.download }) },
} }) }));
import { GET } from "./route";
describe("authenticated document download", () => {
  it("scopes the file lookup and returns private attachment and nosniff headers", async () => {
    state.download.mockResolvedValue({ data: new Blob(["document"], { type: "application/pdf" }), error: null });
    const response = await GET(new NextRequest("http://localhost/api/applicant-portal/files?source=portal&id=doc&download=1"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("content-disposition")).toContain('inline; filename="report_.pdf"');
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(state.filters).toContainEqual(["tenant_id", "tenant-a"]);
    expect(state.filters).toContainEqual(["worker_id", "person"]);
  });
  it("returns 404 for a removed storage object", async () => {
    state.download.mockResolvedValue({ data: null, error: new Error("Not found") });
    expect((await GET(new NextRequest("http://localhost/api/applicant-portal/files?source=portal&id=doc&download=1"))).status).toBe(404);
  });
});
