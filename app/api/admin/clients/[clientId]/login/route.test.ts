import { beforeEach, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { POST } from "./route";
const state = vi.hoisted(() => ({ denied: false, tenant: "tenant" as string | null, provision: vi.fn(), limited: false }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: async () => ({ userId: "admin", email: "admin@test.local", authUser: {} }) }));
vi.mock("@/lib/auth/user-management", () => ({ requireUserManagement: async () => state.denied ? NextResponse.json({ error: "Forbidden" }, { status: 403 }) : null }));
vi.mock("@/lib/email-templates/resolve-effective-tenant", () => ({ resolveEffectiveAdminTenantId: async () => state.tenant }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({}) }));
vi.mock("@/lib/admin/staff-directory", () => ({ createClientPortalLogin: state.provision, staffDirectoryErrorResponse: () => ({ status: 500, error: "private database detail" }) }));
vi.mock("@/lib/security/rate-limit", () => ({ getClientIp: () => "test", enforceRateLimit: async () => state.limited ? NextResponse.json({ error: "Limited" }, { status: 429 }) : null }));
vi.mock("@/lib/tenant/smb-gating", () => ({ requireStaffingEdition: async () => null }));
const id = "11111111-1111-4111-8111-111111111111";
const request = () => new Request("https://test/api/admin/clients/" + id + "/login", { method: "POST", body: JSON.stringify({ email: "client@test.local", password: "StrongLogin!1234", tenantId: "forged" }) });
beforeEach(() => { state.denied = false; state.tenant = "tenant"; state.limited = false; state.provision.mockReset().mockResolvedValue({ userId: "created" }); });
it("requires User Management permission and rate limits account creation", async () => {
  state.denied = true; expect((await POST(request(), { params: Promise.resolve({ clientId: id }) })).status).toBe(403);
  state.denied = false; state.limited = true; expect((await POST(request(), { params: Promise.resolve({ clientId: id }) })).status).toBe(429);
  expect(state.provision).not.toHaveBeenCalled();
});
it("uses the verified actor, tenant, and path identifier", async () => {
  const response = await POST(request(), { params: Promise.resolve({ clientId: id }) });
  expect(response.status).toBe(201); expect(await response.json()).toEqual({ ok: true });
  expect(state.provision).toHaveBeenCalledWith({}, expect.objectContaining({ tenantId: "tenant", clientId: id, actor: { userId: "admin", email: "admin@test.local" } }));
  expect(response.headers.get("Cache-Control")).toContain("no-store");
});
it("rejects invalid identifiers and hides internal errors", async () => {
  expect((await POST(request(), { params: Promise.resolve({ clientId: "bad" }) })).status).toBe(400);
  state.provision.mockRejectedValue(new Error("secret"));
  const response = await POST(request(), { params: Promise.resolve({ clientId: id }) });
  expect(response.status).toBe(500); expect(await response.json()).toEqual({ error: "Could not create client login" });
});
