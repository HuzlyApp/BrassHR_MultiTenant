import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PATCH } from "./route";
const state = vi.hoisted(() => ({ name: "Original", archived: null as string | null, filters: [] as unknown[], mutations: 0 }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: async () => ({ userId: "staff-a" }) }));
vi.mock("@/lib/jobs/tenant", () => ({ resolveStaffTenantId: async () => "tenant-a" }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ from: () => {
  let patch: { company_name?: string; archived_at?: string | null } = {}; let matches = true; let mutation = false;
  const chain: object = new Proxy({}, { get: (_, key) => key === "then" ? (resolve: (value: unknown) => void) => {
    if (mutation && matches) { state.name = patch.company_name ?? state.name; if ("archived_at" in patch) state.archived = patch.archived_at!; state.mutations++; }
    return resolve({ data: mutation && matches ? { company_name: state.name } : null, error: null });
  } : (...args: unknown[]) => {
    state.filters.push([key, ...args]);
    if (key === "update") { patch = args[0] as typeof patch; mutation = true; }
    if (key === "eq" && args[0] === "company_name") matches = matches && args[1] === state.name;
    if ((key === "eq" || key === "is") && args[0] === "archived_at") matches = matches && args[1] === state.archived;
    return chain;
  } }); return chain;
} }) }));
describe("BUG-450 client concurrent edits", () => {
  it("accepts the first tab and rejects a stale second tab atomically", async () => {
    state.name = "Original"; state.archived = null; state.mutations = 0; state.filters = [];
    const context = { params: Promise.resolve({ clientId: "11111111-1111-4111-8111-111111111111" }) };
    const request = (companyName: string) => new NextRequest("https://qa.test/api/admin/clients/id", { method: "PATCH", body: JSON.stringify({ action: "edit", companyName, expectedCompanyName: "Original", expectedArchivedAt: null }) });
    expect((await PATCH(request("First Tab"), context)).status).toBe(200);
    const stale = await PATCH(request("Second Tab"), context);
    expect(stale.status).toBe(409); expect((await stale.json()).error).toMatch(/another tab/);
    expect(state.name).toBe("First Tab"); expect(state.mutations).toBe(1);
    expect(state.filters).toContainEqual(["eq", "tenant_id", "tenant-a"]);
  });
});
