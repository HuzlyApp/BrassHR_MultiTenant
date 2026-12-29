import { beforeEach, expect, it, vi } from "vitest";
import { loadClientPortalInitialData } from "./client-portal.server";

const state = vi.hoisted(() => ({ scope: vi.fn(), rpc: vi.fn(), roster: vi.fn(), data: vi.fn(), edition: vi.fn(), service: vi.fn() }));
vi.mock("@/lib/auth/cached-staff-auth", () => ({ getCachedStaffTenantScope: state.scope }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: state.service }));
vi.mock("@/lib/tenant/smb-gating", () => ({ requireStaffingEdition: state.edition }));
vi.mock("./client-roster", () => ({ loadClientFacilityRoster: state.roster }));
vi.mock("./client-portal-data", () => ({ loadClientPortalData: state.data }));
const auth = { role: "client_portal", userId: "actor", authUser: { id: "actor" } } as never;
const workspace = { isClient: true, facilities: [{ id: "assigned" }], people: [], managers: [], activity: [] };
beforeEach(() => {
  vi.clearAllMocks();
  state.scope.mockResolvedValue({ mode: "scoped", tenantId: "tenant" });
  state.service.mockReturnValue({ rpc: state.rpc });
  state.edition.mockResolvedValue(null);
  state.rpc.mockResolvedValue({ data: workspace, error: null });
  state.roster.mockResolvedValue(workspace);
  state.data.mockResolvedValue({ ...workspace, portalUser: { id: "actor" } });
});
it("loads the verified actor's workspace before enriching a server-rendered page", async () => {
  const result = await loadClientPortalInitialData(auth, "users-roles");
  expect(state.rpc).toHaveBeenCalledWith("facility_workspace", { p_actor: "actor", p_tenant: "tenant", p_facility: null, p_action: "view", p_payload: {} });
  expect(state.roster).toHaveBeenCalledWith(expect.anything(), "tenant", workspace);
  expect(state.data).toHaveBeenCalledWith(expect.anything(), "tenant", "actor", workspace, "users-roles", undefined, undefined);
  expect(state.rpc.mock.invocationCallOrder[0]).toBeLessThan(state.roster.mock.invocationCallOrder[0]);
  expect(result.initialData?.portalUser?.id).toBe("actor");
  expect(result.initialError).toBe("");
});
it("does not enrich records after an actor authorization error", async () => {
  state.rpc.mockResolvedValue({ error: { code: "42501" }, data: null });
  const result = await loadClientPortalInitialData(auth, "candidates");
  expect(state.roster).not.toHaveBeenCalled(); expect(state.data).not.toHaveBeenCalled();
  expect(result.initialData).toBeNull(); expect(result.initialError).toContain("Could not load");
});
it("does not query a tenant without a resolved scope", async () => {
  state.scope.mockResolvedValue({ mode: "unavailable" });
  expect((await loadClientPortalInitialData(auth, "timesheets")).initialData).toBeNull();
  expect(state.rpc).not.toHaveBeenCalled();
});
it("rejects a non-client session before accessing the service client", async () => {
  expect((await loadClientPortalInitialData({ role: "recruiter" } as never, "reports")).initialData).toBeNull();
  expect(state.service).not.toHaveBeenCalled();
});
it("does not return a staff workspace as client data", async () => {
  state.rpc.mockResolvedValue({ data: { ...workspace, isClient: false }, error: null });
  expect((await loadClientPortalInitialData(auth, "reports")).initialData).toBeNull();
  expect(state.roster).not.toHaveBeenCalled();
});
it("shows a retryable error instead of leaking a database failure", async () => {
  state.roster.mockRejectedValue(new Error("private database details"));
  const result = await loadClientPortalInitialData(auth, "candidates");
  expect(result.initialData).toBeNull(); expect(result.initialError).not.toContain("private database details");
});
