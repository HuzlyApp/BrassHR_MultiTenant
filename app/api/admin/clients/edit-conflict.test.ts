import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const state = vi.hoisted(() => ({ current: "Original", version: "2026-12-15T00:00:00.000Z", filters: {} as Record<string, unknown>, patch: {} as Record<string, unknown> }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: async () => ({ userId: "staff" }) }));
vi.mock("@/lib/jobs/tenant", () => ({ resolveStaffTenantId: async () => "tenant" }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ from: () => {
  let updating = false;
  const query = { update: (patch: Record<string, unknown>) => { updating = true; state.patch = patch; return query; }, eq: (key: string, value: unknown) => { state.filters[key] = value; return query; }, select: () => query, neq: () => query, ilike: () => query, limit: () => query,
    maybeSingle: async () => { if (!updating) return { data: null, error: null }; const match = state.filters.updated_at === state.version; if (match) { state.current = String(state.patch.company_name); state.version = String(state.patch.updated_at); } return { data: match ? { id: "client", company_name: state.current } : null, error: null }; } };
  return query;
} }) }));
import { PATCH } from "./[clientId]/route";
beforeEach(() => { state.current = "Original"; state.version = "2026-12-15T00:00:00.000Z"; state.filters = {}; state.patch = {}; });
it("rejects a stale client edit atomically without overwriting the first tab (BUG-450)", async () => {
  const context = { params: Promise.resolve({ clientId: "11111111-1111-4111-8111-111111111111" }) };
  const request = (companyName: string) => new NextRequest("https://app.test/api/admin/clients/id", { method: "PATCH", body: JSON.stringify({ action: "edit", companyName, expectedUpdatedAt: "2026-12-15T00:00:00.000Z" }) });
  expect((await PATCH(request("First edit"), context)).status).toBe(200);
  expect((await PATCH(request("Stale edit"), context)).status).toBe(409);
  expect(state.current).toBe("First edit");
  expect(state.filters.tenant_id).toBe("tenant");
});
