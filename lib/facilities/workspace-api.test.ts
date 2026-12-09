import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { facilityWorkspaceRequest } from "./workspace-api";
const state = vi.hoisted(() => ({ authDenied: false, tenant: "11111111-1111-4111-8111-111111111111" as string | null, error: null as { code: string } | null, rpc: vi.fn() }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: async () => state.authDenied ? NextResponse.json({ error: "Unauthorized" }, { status: 401 }) : { userId: "verified-actor", authUser: { id: "verified-actor" }, role: "facility_manager", godAdmin: false } }));
vi.mock("@/lib/email-templates/resolve-effective-tenant", () => ({ resolveEffectiveAdminTenantId: async () => state.tenant }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ rpc: state.rpc }) }));
const facilityId = "22222222-2222-4222-8222-222222222222";
const personId = "33333333-3333-4333-8333-333333333333";
beforeEach(() => { state.authDenied = false; state.tenant = "11111111-1111-4111-8111-111111111111"; state.error = null; state.rpc.mockReset().mockImplementation(async () => ({ data: { people: [] }, error: state.error })); });
describe("facility workspace API trust boundary", () => {
  it("uses verified actor and tenant, ignoring client-supplied scope", async () => {
    const response = await facilityWorkspaceRequest(new Request(`https://test/api/admin/facility-portal?facilityId=${facilityId}&tenantId=outside`, {
      method: "POST", body: JSON.stringify({ kind: "worker", personId, tenantId: "outside", userId: "attacker" }),
    }), {});
    expect(response.status).toBe(200);
    expect(state.rpc).toHaveBeenCalledWith("facility_workspace", { p_actor: "verified-actor", p_tenant: state.tenant, p_facility: facilityId, p_action: "assign", p_payload: { kind: "worker", personId } });
    expect(response.headers.get("Cache-Control")).toContain("no-store");
  });
  it("rejects unauthenticated and missing-tenant requests before querying", async () => {
    state.authDenied = true;
    expect((await facilityWorkspaceRequest(new Request("https://test/api/admin/facility-portal"), {})).status).toBe(401);
    state.authDenied = false; state.tenant = null;
    expect((await facilityWorkspaceRequest(new Request("https://test/api/admin/facility-portal"), {})).status).toBe(403);
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("rejects malformed facility and person identifiers", async () => {
    expect((await facilityWorkspaceRequest(new Request("https://test/api/admin/facility-portal?facilityId=bad"), {})).status).toBe(400);
    expect((await facilityWorkspaceRequest(new Request("https://test/api/admin/facility-portal", { method: "POST", body: JSON.stringify({ kind: "worker", personId: "bad" }) }), {})).status).toBe(400);
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("returns an authorization denial without leaking database details", async () => {
    state.error = { code: "42501" };
    const response = await facilityWorkspaceRequest(new Request(`https://test/api/admin/facility-portal?facilityId=${facilityId}`), {});
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Facility access denied" });
  });
});

it("links facilities using only the verified actor/tenant and validates the previous client", async () => {
  const clientId = "44444444-4444-4444-8444-444444444444";
  const response = await facilityWorkspaceRequest(new Request(`https://test/api/admin/facilities/${facilityId}/client`, { method: "PUT", body: JSON.stringify({ clientId, previousClientId: null, tenantId: "forged" }) }), { facilityId, linkClient: true });
  expect(response.status).toBe(200);
  expect(state.rpc).toHaveBeenCalledWith("facility_workspace", { p_actor: "verified-actor", p_tenant: state.tenant, p_facility: facilityId, p_action: "link_client", p_payload: { clientId, previousClientId: null } });
});
