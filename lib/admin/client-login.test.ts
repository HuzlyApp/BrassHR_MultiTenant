import { beforeEach, expect, it, vi } from "vitest";
import { createClientPortalLogin } from "./staff-directory";
const state = vi.hoisted(() => ({ existing: null as string | null, create: vi.fn(), remove: vi.fn(), rpc: vi.fn(), linked: true, owner: null as string | null, queries: [] as { table: string; operation: string; filters: [string, unknown][]; value?: unknown }[] }));
vi.mock("@/lib/tenant/tenant-email-uniqueness", async original => ({ ...await original<typeof import("@/lib/tenant/tenant-email-uniqueness")>(), findWorkerTenantEmailConflict: async () => null, findGlobalWorkerEmailConflict: async () => null, findPlatformOwnerEmailConflict: async () => null, findStaffTenantEmailConflict: async () => null }));
vi.mock("@/lib/auth/find-auth-user-by-email", () => ({ findAuthUserIdByEmail: async () => state.existing }));
vi.mock("@/lib/admin/staff-roles", async original => ({ ...await original<typeof import("@/lib/admin/staff-roles")>(), loadAssignableStaffRoles: async () => [{ key: "client_portal", storageKey: "client_portal", aliases: [] }] }));
function client() {
  return { auth: { admin: { createUser: state.create, deleteUser: state.remove } }, rpc: state.rpc, from(table: string) {
    const record = { table, operation: "read", filters: [] as [string, unknown][], value: undefined as unknown }; state.queries.push(record);
    const result = () => ({ error: null, data: table === "clients" ? record.operation === "update" ? state.linked ? { id: "client" } : null : { id: "client", company_name: "Client A", user_id: state.owner } : table === "facility" ? [{ id: "facility" }] : null });
    const chain = { select: () => chain, eq: (key: string, value: unknown) => { record.filters.push([key, value]); return chain; }, is: (key: string, value: unknown) => { record.filters.push([key, value]); return chain; }, ilike: () => chain, limit: () => chain,
      insert: (value: unknown) => { record.operation = "insert"; record.value = value; return chain; }, upsert: (value: unknown) => { record.operation = "upsert"; record.value = value; return chain; }, update: (value: unknown) => { record.operation = "update"; record.value = value; return chain; }, delete: () => { record.operation = "delete"; return chain; },
      maybeSingle: async () => result(), then: (resolve: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve) };
    return chain;
  } };
}
const params = { tenantId: "tenant", clientId: "client", actor: { userId: "admin", email: null }, input: { email: "CLIENT@real-mail.test", password: "StrongLogin!1234" } };
beforeEach(() => { vi.clearAllMocks(); state.existing = null; state.owner = null; state.linked = true; state.queries = []; state.create.mockResolvedValue({ data: { user: { id: "new-user" } }, error: null }); state.remove.mockResolvedValue({ error: null }); state.rpc.mockResolvedValue({ data: {}, error: null }); });
it("creates a Client role account and grants only the client's current tenant-scoped facilities", async () => {
  expect(await createClientPortalLogin(client() as never, params)).toEqual({ userId: "new-user" });
  expect(state.create).toHaveBeenCalledWith(expect.objectContaining({ email: "client@real-mail.test", password: params.input.password, app_metadata: expect.objectContaining({ role: "client_portal", tenant_id: "tenant" }) }));
  expect(state.queries.find(q => q.table === "users" && q.operation === "upsert")?.value).toMatchObject({ role: "client_portal", must_change_password: false, is_active: true });
  expect(state.rpc).toHaveBeenCalledWith("facility_workspace_time_access", { p_actor: "admin", p_tenant: "tenant", p_action: "set_access", p_payload: { userId: "new-user", clientId: "client", facilities: [{ facilityId: "facility", canManageAssignments: false }] } });
  expect(state.queries.find(q => q.table === "facility")?.filters).toEqual(expect.arrayContaining([["tenant_id", "tenant"], ["client_id", "client"]]));
  expect(state.queries.find(q => q.table === "clients" && q.operation === "update")?.filters).toEqual(expect.arrayContaining([["tenant_id", "tenant"], ["id", "client"], ["user_id", null]]));
  expect(JSON.stringify(state.queries)).not.toContain(params.input.password);
});
it("rejects weak passwords before querying or provisioning", async () => {
  await expect(createClientPortalLogin(client() as never, { ...params, input: { ...params.input, password: "weak" } })).rejects.toMatchObject({ status: 400 });
  expect(state.create).not.toHaveBeenCalled(); expect(state.queries).toEqual([]);
});
it("does not reset or repurpose an existing login", async () => {
  state.existing = "existing-user";
  await expect(createClientPortalLogin(client() as never, params)).rejects.toMatchObject({ status: 409 });
  expect(state.create).not.toHaveBeenCalled(); expect(state.remove).not.toHaveBeenCalled();
});
it("rejects clients that already have a primary login", async () => {
  state.owner = "existing-user";
  await expect(createClientPortalLogin(client() as never, params)).rejects.toMatchObject({ status: 409 });
  expect(state.create).not.toHaveBeenCalled();
});
it.each(["grants", "concurrent owner"])("cleans up the new account when setup fails at %s", async failure => {
  if (failure === "grants") state.rpc.mockResolvedValue({ error: { code: "42501" } }); else state.linked = false;
  await expect(createClientPortalLogin(client() as never, params)).rejects.toBeDefined();
  expect(state.remove).toHaveBeenCalledWith("new-user");
  for (const query of state.queries.filter(q => q.operation === "delete")) expect(query.filters).toContainEqual(["tenant_id", "tenant"]);
});
