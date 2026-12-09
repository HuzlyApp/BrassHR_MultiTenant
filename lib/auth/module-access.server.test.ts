import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import { authorizeStaffHttpAccess } from "./module-access.server";

const state = vi.hoisted(() => ({
  active: true, edit: true, resourceRead: false,
  profile: null as Promise<unknown> | null,
  filters: [] as Array<[string, string, unknown]>,
  role: "admin",
}));
const tenantId = "11111111-1111-4111-8111-111111111111";
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({
  from(table: string) {
    let columns = "";
    const execute = () => {
      if (table === "users" && columns === "god_admin") return { data: { god_admin: false }, error: null };
      if (table === "users") return state.profile ?? { data: { tenant_id: tenantId, role: "admin", is_active: state.active }, error: null };
      if (table === "permission_resources") {
        state.resourceRead = true;
        return { data: [
          { key: "hiring", page_prefixes: [], api_prefixes: ["/api/admin/jobs"], always_granted: false },
          { key: "dashboard", page_prefixes: ["/admin_recruiter/home"], api_prefixes: [], always_granted: true },
        ], error: null };
      }
      if (table === "staff_roles") return { data: [{ key: state.role, storage_key: state.role, aliases: [] }], error: null };
      if (table === "tenant_roles") return { data: [{ role_key: state.role }], error: null };
      if (table === "user_roles") return { data: { role: state.role, is_active: true }, error: null };
      if (table === "tenant_role_permissions") return { data: { can_view: true, can_edit: state.edit, can_delete: false }, error: null };
      throw new Error(`Unexpected table ${table}`);
    };
    const query = {
      select(value: string) { columns = value; return query; },
      eq(key: string, value: unknown) { state.filters.push([table, key, value]); return query; },
      order() { return query; },
      maybeSingle: async () => execute(),
      then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) { return Promise.resolve(execute()).then(resolve, reject); },
    };
    return query;
  },
}) }));
const input = { user: { id: "staff-a", app_metadata: {}, user_metadata: {} } as User, pathname: "/api/admin/jobs", method: "POST" };

beforeEach(() => { state.active = true; state.edit = true; state.resourceRead = false; state.profile = null; state.filters = []; state.role = "admin"; });

describe("fresh staff authorization reads", () => {
  it("authorizes the bare recruiter landing URL using dashboard grants while rejecting disabled staff", async () => {
    const request = { ...input, pathname: "/admin_recruiter", method: "GET" };
    expect(await authorizeStaffHttpAccess(request)).toEqual({ ok: true });
    state.active = false;
    expect(await authorizeStaffHttpAccess(request)).toMatchObject({ ok: false, status: 403 });
  });
  it.each(["/api/admin/header-search", "/api/admin/header-data", "/api/admin/dashboard-overview", "/api/admin/facilities", "/api/admin/candidates/id", "/api/workers", "/admin_recruiter/settings"])("denies facility manager access to %s even with broad grants", async pathname => {
    state.role = "facility_manager";
    expect(await authorizeStaffHttpAccess({ ...input, pathname, method: "GET" })).toMatchObject({ ok: false, status: 403 });
  });
  it.each(["/api/admin/facility-portal", "/admin_recruiter/facilities", "/admin_recruiter/my-facilities", "/admin_recruiter/home", "/api/admin/access", "/api/auth/recruiter-onboarding-status"])("allows the manager surface %s", async pathname => {
    state.role = "facility_manager";
    expect(await authorizeStaffHttpAccess({ ...input, pathname, method: "GET" })).toEqual({ ok: true });
  });
  it("loads resources while the independent profile read is pending", async () => {
    let release!: (value: unknown) => void;
    state.profile = new Promise(resolve => { release = resolve; });
    const pending = authorizeStaffHttpAccess(input);
    await vi.waitFor(() => expect(state.resourceRead).toBe(true));
    release({ data: { tenant_id: tenantId, role: "admin", is_active: true }, error: null });
    expect(await pending).toEqual({ ok: true });
    expect(state.filters).toContainEqual(["tenant_role_permissions", "tenant_id", tenantId]);
    expect(state.filters).toContainEqual(["user_roles", "user_id", "staff-a"]);
  });
  it("observes permission revocation on the next request", async () => {
    expect(await authorizeStaffHttpAccess(input)).toEqual({ ok: true });
    state.edit = false;
    expect(await authorizeStaffHttpAccess(input)).toMatchObject({ ok: false, status: 403 });
  });
  it("still rejects disabled profiles", async () => {
    state.active = false;
    expect(await authorizeStaffHttpAccess(input)).toMatchObject({ ok: false, status: 403 });
  });
});

it("distinguishes an unknown route without granting it access", async()=>{
 expect(await authorizeStaffHttpAccess({...input,pathname:"/admin_recruiter/does-not-exist",method:"GET"})).toMatchObject({ok:false,code:"unmapped"});
});

it.each(["/api/admin/users", "/api/admin/clients", "/api/admin/facilities", "/admin_recruiter/settings"])("denies Client internal modules despite broad grants: %s", async pathname => {
  state.role = "client_portal";
  expect(await authorizeStaffHttpAccess({ ...input, pathname, method: "GET" })).toMatchObject({ ok: false, status: 403 });
});
it.each(["/admin_recruiter/clients", "/admin_recruiter/facilities", "/api/admin/facility-portal", "/api/auth/recruiter-onboarding-status"])("allows Client scoped reads: %s", async pathname => {
  state.role = "client_portal";
  expect(await authorizeStaffHttpAccess({ ...input, pathname, method: "GET" })).toEqual({ ok: true });
});
it("denies Client assignment writes", async () => {
  state.role = "client_portal";
  expect(await authorizeStaffHttpAccess({ ...input, pathname: "/api/admin/facility-portal", method: "POST" })).toMatchObject({ ok: false });
});
