import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
const state = vi.hoisted(() => ({ archived: true, filters: [] as unknown[] }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: async () => ({ authUser: { id: "staff" } }) }));
vi.mock("@/lib/auth/staff-tenant-scope", () => ({ resolveStaffTenantScope: async () => ({ mode: "scoped", tenantId: "tenant-a" }) }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ from: (table: string) => {
  const data = table === "clients" ? [{ id: "client-a", company_name: "QA Client", archived_at: state.archived ? "2026-01-01" : null, onboarding_status: "completed" }] : [];
  const chain: object = new Proxy({}, { get: (_, key) => key === "then" ? (resolve: (value: unknown) => void) => resolve({ data, error: null }) : (...args: unknown[]) => { state.filters.push([table, key, ...args]); return chain; } });
  return chain;
} }) }));
describe("BUG-454 archived client labels", () => {
  it.each([true, false])("returns the actual archived status = %s", async archived => {
    state.archived = archived; state.filters = [];
    const response = await GET(new NextRequest(`https://qa.test/api/admin/clients${archived ? "?archived=1" : ""}`));
    expect(response.status).toBe(200);
    expect((await response.json()).clients[0].status).toBe(archived ? "Archived" : "Onboarded");
    expect(state.filters).toContainEqual(["clients", "eq", "tenant_id", "tenant-a"]);
    expect(state.filters).toContainEqual(["clients", "filter", "archived_at", archived ? "not.is" : "is", null]);
  });
});
