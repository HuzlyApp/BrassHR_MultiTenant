import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
const mocks = vi.hoisted(() => ({ calls: [] as unknown[], insert: vi.fn() }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: async () => ({ authUser: { id: "staff" } }) }));
vi.mock("@/lib/auth/staff-tenant-scope", () => ({ resolveStaffTenantScope: async () => ({ mode: "scoped", tenantId: "tenant-a" }) }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ from: (table: string) => {
  const chain: object = new Proxy({}, { get: (_, key) => key === "then" ? (resolve: (value: unknown) => void) => resolve({ data: { id: "existing" }, error: null }) : (...args: unknown[]) => { if (key === "insert") mocks.insert(...args); mocks.calls.push([table, key, ...args]); return chain; } }); return chain;
} }) }));
describe("BUG-391 duplicate clients", () => {
  it("returns a clear conflict before creating another client or facility", async () => {
    const response = await POST(new NextRequest("https://qa.test/api/admin/clients", { method: "POST", body: JSON.stringify({ companyName: "  QA Client  " }) }));
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/already exists/);
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.calls).toContainEqual(["clients", "eq", "tenant_id", "tenant-a"]);
    expect(mocks.calls).toContainEqual(["clients", "ilike", "company_name", "QA Client"]);
  });
});
