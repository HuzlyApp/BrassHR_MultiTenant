import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const state = vi.hoisted(() => ({ filters: [] as unknown[][] }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: async () => ({ authUser: { id: "staff" } }) }));
vi.mock("@/lib/auth/staff-tenant-scope", () => ({ resolveStaffTenantScope: async () => ({ mode: "scoped", tenantId: "tenant-a" }) }));
vi.mock("@/lib/scheduling/time-off-service", () => ({
  loadScheduledTimeOff: async () => [],
  tenantTimeOffQuery: () => {
    const query: object = new Proxy({}, { get: (_, key) => key === "then" ? (resolve: (value: unknown) => void) => resolve({ data: [], error: null }) : () => query });
    return query;
  },
}));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ from: (table: string) => {
  const query: object = new Proxy({}, { get: (_, key) => key === "then" ? (resolve: (value: unknown) => void) => resolve({ data: state.filters.some(f => f[1] === "is" && f[2] === "archived_at" && f[3] === null) ? [{ id: "active", name: "Active" }, { id: "hidden", name: "Archived client facility", client_id: "client-a", clients: { tenant_id: "tenant-a", archived_at: "2026-01-01" } }] : [{ id: "archived", name: "Archived" }], error: null }) : (...args: unknown[]) => { state.filters.push([table, key, ...args]); return query; } });
  return query;
} }) }));
import { GET } from "./route";
it("only offers unarchived facilities in the current tenant", async () => {
  state.filters = [];
  const response = await GET(new NextRequest("http://localhost/api/admin/scheduling/who-is-off?start=2027-03-01&end=2027-03-07"));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ facilities: [{ id: "active", name: "Active" }] });
  expect(state.filters).toContainEqual(["facility", "eq", "tenant_id", "tenant-a"]);
});
