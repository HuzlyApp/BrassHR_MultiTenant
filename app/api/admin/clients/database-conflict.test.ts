import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { CLIENT_COMPANY_NAME_CONFLICT_MESSAGE } from "@/lib/clients/validation";
import { POST } from "./route";
import { PATCH } from "./[clientId]/route";
const state = vi.hoisted(() => ({ error: { code: "23505", message: "" } }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: async () => ({ userId: "staff", authUser: { id: "staff" } }) }));
vi.mock("@/lib/auth/staff-tenant-scope", () => ({ resolveStaffTenantScope: async () => ({ mode: "scoped", tenantId: "tenant-a" }) }));
vi.mock("@/lib/jobs/tenant", () => ({ resolveStaffTenantId: async () => "tenant-a" }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ from: () => {
  let mutation = false;
  const chain: object = new Proxy({}, { get: (_, key) => key === "then"
    ? (resolve: (value: unknown) => void) => resolve({ data: null, error: mutation ? state.error : null })
    : () => { if (key === "insert" || key === "update") mutation = true; return chain; } });
  return chain;
} }) }));
beforeEach(() => { state.error = { code: "23505", message: CLIENT_COMPANY_NAME_CONFLICT_MESSAGE }; });
const requests = {
  create: () => POST(new NextRequest("https://qa.test/api/admin/clients", { method: "POST", body: JSON.stringify({ companyName: "QA Client" }) })),
  edit: () => PATCH(new NextRequest("https://qa.test/api/admin/clients/id", { method: "PATCH", body: JSON.stringify({ action: "edit", companyName: "QA Client", expectedCompanyName: "Original", expectedArchivedAt: null }) }), { params: Promise.resolve({ clientId: "11111111-1111-4111-8111-111111111111" }) }),
};
describe("BUG-391 concurrent database conflicts", () => {
  it.each(["create", "edit"] as const)("returns a clear conflict when %s loses the database race", async action => {
    const response = await requests[action]();
    expect(response.status).toBe(409);
    expect((await response.json()).error).toBe(CLIENT_COMPANY_NAME_CONFLICT_MESSAGE);
  });
  it("does not mislabel another unique-constraint error as a company-name conflict", async () => {
    state.error.message = "duplicate key violates clients_pkey";
    expect((await requests.edit()).status).toBe(500);
  });
});
