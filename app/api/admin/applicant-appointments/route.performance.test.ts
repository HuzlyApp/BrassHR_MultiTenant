import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const state = vi.hoisted(() => ({ queries: [] as Array<{ table: string; eq: Array<unknown[]>; or: string[] }>, data: {} as Record<string, unknown[]> }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: async () => ({ authUser: { id: "staff" } }) }));
vi.mock("@/lib/auth/staff-tenant-scope", () => ({ resolveStaffTenantScope: async () => ({ mode: "scoped", tenantId: "tenant-a" }) }));
vi.mock("@/lib/interviews/list-interview-applicants", () => ({ listInterviewApplicants: async () => [] }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ from(table: string) {
  const record = { table, eq: [] as unknown[][], or: [] as string[] };
  state.queries.push(record);
  const q = {
    select: () => q, order: () => q, limit: () => q, in: () => q, neq: () => q,
    eq: (...args: unknown[]) => { record.eq.push(args); return q; },
    or: (value: string) => { record.or.push(value); return q; },
    then: (resolve: (data: unknown) => unknown) => Promise.resolve({ data: state.data[table] ?? [], error: null }).then(resolve),
  };
  return q;
} }) }));
import { GET } from "./route";
const workerId = "11111111-1111-4111-8111-111111111111";
beforeEach(() => { state.queries = []; state.data = {}; });
describe("candidate interview query scoping", () => {
  it("scopes schedules before retrieving the limited page and preserves legacy applicant links", async () => {
    state.data.applicants = [{ id: "22222222-2222-4222-8222-222222222222", worker_id: workerId, full_name: "Test candidate" }];
    state.data.interview_schedules = [{ id: "interview", applicant_id: "22222222-2222-4222-8222-222222222222", worker_id: null, status: "upcoming", scheduled_date: "2099-01-01", start_time: "10:00:00", end_time: "11:00:00", timezone: "America/New_York", created_at: "2026-01-01", updated_at: "2026-01-01" }];
    const response = await GET(new NextRequest(`http://localhost/api/admin/applicant-appointments?tab=upcoming&workerId=${workerId}`));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.interviews[0].workerId).toBe(workerId);
    expect(body.counts).toEqual({ upcoming: 1, recent: 0 });
    const schedules = state.queries.find(q => q.table === "interview_schedules")!;
    expect(schedules.eq).toContainEqual(["tenant_id", "tenant-a"]);
    expect(schedules.or[0]).toContain(`worker_id.eq.${workerId}`);
    expect(schedules.or[0]).toContain("applicant_id.in.(22222222-2222-4222-8222-222222222222)");
    expect(state.queries.find(q => q.table === "worker")!.eq).toContainEqual(["tenant_id", "tenant-a"]);
  });
  it("rejects malformed worker filters before interpolating an OR expression", async () => {
    const response = await GET(new NextRequest("http://localhost/api/admin/applicant-appointments?workerId=invalid"));
    expect(response.status).toBe(400);
    expect(state.queries.every(q => q.or.length === 0)).toBe(true);
  });
});
