import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { facilityWorkspaceRequest } from "./workspace-api";
const state = vi.hoisted(() => ({ authDenied: false, tenant: "11111111-1111-4111-8111-111111111111" as string | null, error: null as { code: string } | null, rpc: vi.fn(), detail: vi.fn(), role: "facility_manager", clientRoster: vi.fn() }));
vi.mock("./client-roster", () => ({ loadClientFacilityRoster: state.clientRoster }));
vi.mock("./person-detail", () => ({ facilityPersonDetailResponse: state.detail }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: async () => state.authDenied ? NextResponse.json({ error: "Unauthorized" }, { status: 401 }) : { userId: "verified-actor", authUser: { id: "verified-actor" }, role: state.role, godAdmin: false } }));
vi.mock("@/lib/email-templates/resolve-effective-tenant", () => ({ resolveEffectiveAdminTenantId: async () => state.tenant }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ rpc: state.rpc }) }));
const facilityId = "22222222-2222-4222-8222-222222222222";
const personId = "33333333-3333-4333-8333-333333333333";
beforeEach(() => { state.role = "facility_manager"; state.clientRoster.mockReset(); state.authDenied = false; state.tenant = "11111111-1111-4111-8111-111111111111"; state.error = null; state.detail.mockReset().mockImplementation(async () => NextResponse.json({ profile: {} })); state.rpc.mockReset().mockImplementation(async () => ({ data: { people: [] }, error: state.error })); });
describe("facility workspace API trust boundary", () => {
  it("passes a selected section only after fresh roster authorization", async () => {
    const person = { person_id: personId, kind: "applicant", facility_id: facilityId };
    state.rpc.mockResolvedValueOnce({ data: { people: [person] }, error: null });
    const response = await facilityWorkspaceRequest(new Request(`https://test/api/admin/facility-portal/people/applicant/${personId}?facilityId=${facilityId}&personView=profile`), { person: { kind: "applicant", personId } });
    expect(response.status).toBe(200);
    expect(state.detail).toHaveBeenCalledWith(expect.anything(), state.tenant, person, null, "profile");
  });
  it("rejects invalid person projections without loading the roster", async () => {
    const response = await facilityWorkspaceRequest(new Request(`https://test/api/admin/facility-portal/people/applicant/${personId}?personView=unknown`), { person: { kind: "applicant", personId } });
    expect(response.status).toBe(400);
    expect(state.rpc).not.toHaveBeenCalled();
    expect(state.detail).not.toHaveBeenCalled();
  });
  it("reauthorizes submitted and matched client candidates through the People transaction", async () => {
    state.role = "client_portal";
    const person = { person_id: personId, kind: "applicant", facility_id: facilityId, assignment_status: "matched" };
    state.rpc.mockResolvedValueOnce({ data: { people: [person] }, error: null });
    const response = await facilityWorkspaceRequest(new Request(`https://test/api/admin/facility-portal/people/applicant/${personId}?facilityId=${facilityId}&file=resume:one`), { person: { kind: "applicant", personId } });
    expect(response.status).toBe(200);
    expect(state.rpc).toHaveBeenCalledWith("client_staffing_portal", { p_actor: "verified-actor", p_tenant: state.tenant, p_action: "people", p_payload: { view: "all" } });
    expect(state.detail).toHaveBeenCalledWith(expect.anything(), state.tenant, person, "resume:one");
  });
  it("does not use another facility's relationship or an old removed match for a client profile", async () => {
    state.role = "client_portal";
    const request = () => new Request(`https://test/api/admin/facility-portal/people/applicant/${personId}?facilityId=${facilityId}`);
    state.rpc.mockResolvedValueOnce({ data: { people: [{ person_id: personId, kind: "applicant", facility_id: personId }] }, error: null });
    expect((await facilityWorkspaceRequest(request(), { person: { kind: "applicant", personId } })).status).toBe(403);
    expect((await facilityWorkspaceRequest(request(), { person: { kind: "applicant", personId } })).status).toBe(403);
    expect(state.detail).not.toHaveBeenCalled();
  });
  it("denies guessed, revoked, and wrong-kind people before loading any profile or file", async () => {
    const request = () => new Request(`https://test/api/admin/facility-portal/people/worker/${personId}?facilityId=${facilityId}&file=resume:guessed`);
    const input = { person: { kind: "worker", personId } };
    expect((await facilityWorkspaceRequest(request(), input)).status).toBe(403);
    state.rpc.mockResolvedValueOnce({ data: { people: [{ person_id: personId, kind: "applicant" }] }, error: null });
    expect((await facilityWorkspaceRequest(request(), input)).status).toBe(403);
    state.error = { code: "42501" };
    expect((await facilityWorkspaceRequest(request(), input)).status).toBe(403);
    expect(state.detail).not.toHaveBeenCalled();
  });
  it("loads details only from a fresh authorized roster and ignores options and supplied tenant", async () => {
    const person = { person_id: personId, kind: "applicant", facility_id: facilityId };
    state.rpc.mockResolvedValueOnce({ data: { people: [person] }, error: null });
    const response = await facilityWorkspaceRequest(new Request(`https://test/api/admin/facility-portal/people/applicant/${personId}?facilityId=${facilityId}&options=1&tenantId=outside&file=resume:one`), { person: { kind: "applicant", personId } });
    expect(response.status).toBe(200);
    expect(state.rpc).toHaveBeenCalledWith("facility_workspace", expect.objectContaining({ p_actor: "verified-actor", p_tenant: state.tenant, p_facility: facilityId, p_action: "view" }));
    expect(state.detail).toHaveBeenCalledWith(expect.anything(), state.tenant, person, "resume:one");
  });
  it("rejects malformed person details before querying", async () => {
    for (const person of [{ kind: "admin", personId }, { kind: "worker", personId: "bad" }]) {
      expect((await facilityWorkspaceRequest(new Request("https://test/api/admin/facility-portal"), { person })).status).toBe(400);
    }
    expect(state.rpc).not.toHaveBeenCalled();
  });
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

it("loads Client profile data only after the database verifies that actor and facility", async () => {
  state.role = "client_portal";
  const workspace = { isClient: true, facilities: [{ id: facilityId }], people: [] };
  const person = { person_id: personId, kind: "worker", facility_id: facilityId };
  state.rpc.mockResolvedValueOnce({ data: workspace, error: null });
  state.clientRoster.mockResolvedValueOnce({ ...workspace, people: [person] });
  const response = await facilityWorkspaceRequest(new Request(`https://test/api/admin/facility-portal/people/worker/${personId}?facilityId=${facilityId}`), { person: { kind: "worker", personId } });
  expect(response.status).toBe(200);
  expect(state.clientRoster).toHaveBeenCalledWith(expect.anything(), state.tenant, workspace, facilityId);
  expect(state.detail).toHaveBeenCalledWith(expect.anything(), state.tenant, person, null);
});
it("does not enrich Client records when the database rejects access", async () => {
  state.role = "client_portal"; state.error = { code: "42501" };
  expect((await facilityWorkspaceRequest(new Request("https://test/api/admin/facility-portal"), {})).status).toBe(403);
  expect(state.clientRoster).not.toHaveBeenCalled();
});

it("rejects unknown portal views before any RPC call", async () => {
  state.role = "client_portal";
  expect((await facilityWorkspaceRequest(new Request("https://test/api/admin/facility-portal?view=unknown"), {})).status).toBe(400);
  expect(state.rpc).not.toHaveBeenCalled();
});
it("does not load supplemental portal data after the workspace rejects the actor", async () => {
  state.role = "client_portal"; state.error = { code: "42501" };
  expect((await facilityWorkspaceRequest(new Request("https://test/api/admin/facility-portal?view=timesheets"), {})).status).toBe(403);
  expect(state.clientRoster).not.toHaveBeenCalled();
});

it("serves the portal view only after actor validation and scoped roster enrichment", async () => {
  state.role = "client_portal";
  const workspace = { isClient: true, facilities: [], people: [], managers: [], activity: [] };
  state.rpc.mockResolvedValueOnce({ data: workspace, error: null });
  state.clientRoster.mockResolvedValueOnce(workspace);
  const response = await facilityWorkspaceRequest(new Request("https://test/api/admin/facility-portal?view=timesheets&tenantId=forged&workerId=forged"), {});
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(state.rpc).toHaveBeenCalledWith("facility_workspace", expect.objectContaining({ p_actor: "verified-actor", p_tenant: state.tenant }));
  expect(await response.json()).toMatchObject({ timesheetEntries: [], facilities: [] });
});
it("requires a client workspace for a client view", async () => {
  state.role = "client_portal";
  state.rpc.mockResolvedValueOnce({ data: { isClient: false, facilities: [] }, error: null });
  expect((await facilityWorkspaceRequest(new Request("https://test/api/admin/facility-portal?view=audit-log"), {})).status).toBe(403);
});
