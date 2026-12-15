import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PATCH } from "./route";

const state = vi.hoisted(() => ({ duplicate: false, error: false, updates: 0, filters: [] as unknown[][] }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: async () => ({ userId: "staff-a" }) }));
vi.mock("@/lib/jobs/tenant", () => ({ resolveStaffTenantId: async () => "tenant-a" }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ from: (table: string) => {
  let mutation = false;
  const chain: object = new Proxy({}, { get: (_, key) => key === "then"
    ? (resolve: (value: unknown) => void) => resolve(mutation
      ? { data: { id: "client-a" }, error: null }
      : table === "tenant_categories"
        ? { data: null, error: null }
        : { data: state.duplicate ? { id: "other-client" } : null, error: state.error ? { message: "unavailable" } : null })
    : (...args: unknown[]) => {
      if (key === "update") { mutation = true; state.updates++; }
      state.filters.push([key, ...args]); return chain;
    } });
  return chain;
} }) }));

const clientId = "11111111-1111-4111-8111-111111111111";
const edit = () => PATCH(new NextRequest("https://qa.test/api/admin/clients/" + clientId, {
  method: "PATCH", body: JSON.stringify({ action: "edit", companyName: "  QA_100% Client  ", expectedUpdatedAt: "2026-12-01T00:00:00.000Z" }),
}), { params: Promise.resolve({ clientId }) });

beforeEach(() => { state.duplicate = false; state.error = false; state.updates = 0; state.filters = []; });
describe("BUG-391 duplicate client renames", () => {
  it("rejects another client name before updating and scopes the lookup to the tenant, excluding itself", async () => {
    state.duplicate = true;
    const response = await edit();
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/already exists/);
    expect(state.updates).toBe(0);
    expect(state.filters).toContainEqual(["eq", "tenant_id", "tenant-a"]);
    expect(state.filters).toContainEqual(["neq", "id", clientId]);
    expect(state.filters).toContainEqual(["ilike", "company_name", "QA\\_100\\% Client"]);
  });
  it("allows a unique name", async () => {
    expect((await edit()).status).toBe(200);
    expect(state.updates).toBe(1);
  });
  it("does not update when the duplicate lookup fails", async () => {
    state.error = true;
    expect((await edit()).status).toBe(500);
    expect(state.updates).toBe(0);
  });
});
