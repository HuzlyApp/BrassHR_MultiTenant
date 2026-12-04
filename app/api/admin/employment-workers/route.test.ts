import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const mocks = vi.hoisted(() => ({ calls: [] as Array<[string, string, unknown]>, rows: {} as Record<string, unknown[]> }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: async () => ({ authUser: { id: "staff-a" } }) }));
vi.mock("@/lib/auth/staff-tenant-scope", () => ({ resolveStaffTenantScope: async () => ({ mode: "scoped", tenantId: "tenant-a" }) }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ from: (table: string) => {
  const query = { select: () => query, order: () => query, eq: (key: string, value: unknown) => { mocks.calls.push([table, key, value]); return query; },
    is: (key: string, value: unknown) => { mocks.calls.push([table, key, value]); return query; }, not: (key: string, op: string, value: unknown) => { mocks.calls.push([table, key, `${op}:${value}`]); return query; },
    in: () => query, then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: mocks.rows[table] ?? [], error: null }).then(resolve) };
  return query;
} }) }));
import { GET } from "./route";
beforeEach(() => { mocks.calls = []; mocks.rows = {}; });
describe("single-worker directory details", () => {
  it.each([
    {rate:null,period:"Hourly",expected:"—"},
    {rate:"25-35",period:"Hourly",expected:"—"},
    {rate:"1200",period:"Weekly",expected:"$ 1200 / wk"},
  ])("BUG-372 uses only the recorded agreed rate: $rate", async ({rate,period,expected}) => {
    mocks.rows.workers = [{id:"employment-a",tenant_id:"tenant-a",candidate_id:"candidate-a",first_name:"QA",last_name:"Worker",application_snapshot:{pay_rate:"25-35"}}];
    mocks.rows.worker = [{id:"candidate-a",hourly_rate:rate,pay_rate_period:period}];
    mocks.rows.job_applications = [{id:"app-a",worker_id:"candidate-a",job_requisitions:{pay_rate_min:25,pay_rate_max:35}}];
    const response = await GET(new NextRequest("https://qa.test/api/admin/employment-workers"));
    expect(response.status).toBe(200);
    expect((await response.json()).workers[0].pay_rate).toBe(expected);
  });
  it("filters the shared directory assignment projection by tenant and candidate", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect((await GET(new NextRequest(`https://example.test/api/admin/employment-workers?candidateId=${id}`))).status).toBe(200);
    expect(mocks.calls).toContainEqual(["workers", "tenant_id", "tenant-a"]);
    expect(mocks.calls).toContainEqual(["workers", "candidate_id", id]);
    expect(mocks.calls).toContainEqual(["workers", "archived_at", null]);
    expect(mocks.calls).toContainEqual(["workers", "directory_role", "worker"]);
  });
  it("filters managers directory by directory_role", async () => {
    expect(
      (await GET(new NextRequest("https://example.test/api/admin/employment-workers?directoryRole=manager"))).status
    ).toBe(200);
    expect(mocks.calls).toContainEqual(["workers", "directory_role", "manager"]);
  });
  it("rejects malformed candidate IDs", async () => {
    expect((await GET(new NextRequest("https://example.test/api/admin/employment-workers?candidateId=invalid"))).status).toBe(400);
    expect(mocks.calls).toEqual([]);
  });
  it("loads only archived records in the archive view", async () => {
    expect((await GET(new NextRequest("https://example.test/api/admin/employment-workers?archived=1"))).status).toBe(200);
    expect(mocks.calls).toContainEqual(["workers", "archived_at", "is:null"]);
  });
});
