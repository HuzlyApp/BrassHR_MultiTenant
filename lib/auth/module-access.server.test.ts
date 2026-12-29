import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import { authorizeStaffHttpAccess, loadSessionGrants } from "./module-access.server";

const state = vi.hoisted(() => ({
  profileReads: 0, tenantRead: false, truncated: false, grantRead: false, grantError: false, foreignGrantOnly: false, rolesPending: null as Promise<unknown> | null,
  active: true, edit: true, resourceRead: false, godRead: null as Promise<unknown> | null,
  profile: null as Promise<unknown> | null,
  filters: [] as Array<[string, string, unknown]>,
  role: "admin",
  editionCategory: "Staffing",
  editionRead: null as Promise<unknown> | null, staffRolesRead: false,
  grants: null as Record<string, { canView: boolean; canEdit: boolean; canDelete: boolean } | null> | null,
}));
const tenantId = "11111111-1111-4111-8111-111111111111";
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({
  from(table: string) {
    let columns = "";
    let resourceKey = "";
    let resourceKeys: string[] = [];
    const execute = () => {
      if (table === "users" && columns === "god_admin") return state.godRead ?? { data: { god_admin: false }, error: null };
      if (table === "users") { state.profileReads++; return state.profile ?? { data: { tenant_id: tenantId, role: "admin", is_active: state.active }, error: null }; }
      if (table === "permission_resources") {
        state.resourceRead = true;
        return { data: [
          { key: "hiring", page_prefixes: [], api_prefixes: ["/api/admin/jobs", "/api/admin/job-applications", "/api/admin/profession-documents"], always_granted: false },
          { key: "people", page_prefixes: [], api_prefixes: ["/api/admin/profession-documents"], always_granted: false },
          { key: "settings_company", page_prefixes: [], api_prefixes: ["/api/admin/profession-documents"], always_granted: false },
          { key: "organization", page_prefixes: ["/admin_recruiter/clients", "/admin_recruiter/facilities"], api_prefixes: ["/api/admin/clients", "/api/admin/facilities"], always_granted: false },
          { key: "dashboard", page_prefixes: ["/admin_recruiter/home"], api_prefixes: [], always_granted: true },
        ], error: null };
      }
      if (table === "tenants") { state.tenantRead = true; return { data: { id: tenantId }, error: null }; }
      if (table === "tenant_categories") return state.editionRead ?? { data: { category: state.editionCategory }, error: null };
      if (table === "staff_roles") { state.staffRolesRead = true; if (state.rolesPending) return state.rolesPending; return { data: [{ key: state.role, storage_key: state.role, aliases: [] }], error: null }; }
      if (table === "tenant_roles") return { data: [{ role_key: state.role }], error: null };
      if (table === "user_roles") return { data: { role: state.role, is_active: true }, error: null };
      if (table === "tenant_role_permissions" && columns === "role_key, resource_key, can_view, can_edit, can_delete") {
        state.grantRead = true;
        const data = resourceKeys.flatMap(key => {
          const grant = state.grants ? state.grants[key] : { canView: true, canEdit: state.edit, canDelete: false };
          return grant ? [{ role_key: state.foreignGrantOnly ? "another-role" : state.role, resource_key: key, can_view: grant.canView, can_edit: grant.canEdit, can_delete: grant.canDelete }] : [];
        });
        return { data, count: data.length + (state.truncated ? 10 : 0), error: state.grantError ? { message: "Unavailable" } : null };
      }
      if (table === "tenant_role_permissions") {
        if (state.grants) {
          const grant = state.grants[resourceKey];
          if (!grant) return { data: null, error: null };
          return { data: { can_view: grant.canView, can_edit: grant.canEdit, can_delete: grant.canDelete }, error: null };
        }
        return { data: { can_view: true, can_edit: state.edit, can_delete: false }, error: null };
      }
      throw new Error(`Unexpected table ${table}`);
    };
    const query = {
      select(value: string) { columns = value; return query; },
      eq(key: string, value: unknown) {
        state.filters.push([table, key, value]);
        if (key === "resource_key") resourceKey = String(value);
        return query;
      },
      in(key: string, values: string[]) { if (key === "resource_key") resourceKeys = values; return query; },
      or() { return query; },
      order() { return query; },
      maybeSingle: async () => execute(),
      then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) { return Promise.resolve(execute()).then(resolve, reject); },
    };
    return query;
  },
}) }));
const input = { user: { id: "staff-a", app_metadata: {}, user_metadata: {} } as User, pathname: "/api/admin/jobs", method: "POST" };

beforeEach(() => { state.profileReads = 0; state.tenantRead = false; state.truncated = false; state.grantRead = false; state.grantError = false; state.foreignGrantOnly = false; state.rolesPending = null; state.godRead = null; state.active = true; state.edit = true; state.resourceRead = false; state.profile = null; state.filters = []; state.role = "admin"; state.editionCategory = "Staffing"; state.editionRead = null; state.staffRolesRead = false; state.grants = null; });

describe("fresh staff authorization reads", () => {
  it("enforces configurable Client Admin Time grants and blocks internal pages", async () => {
    state.role="client_admin";
    state.grants={client_approvals:{canView:true,canEdit:false,canDelete:false}};
    expect(await authorizeStaffHttpAccess({...input,pathname:"/api/admin/facility-portal/time/approvals",method:"GET"})).toEqual({ok:true});
    expect(await authorizeStaffHttpAccess({...input,pathname:"/api/admin/facility-portal/time/timesheets/11111111-1111-4111-8111-111111111111/approve",method:"POST"})).toMatchObject({ok:false});
    expect(await authorizeStaffHttpAccess({...input,pathname:"/api/admin/jobs",method:"GET"})).toMatchObject({ok:false});
  });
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

it("lets a recruiter with Hiring view open profession documents without company settings", async () => {
  state.role = "recruiter";
  state.grants = {
    hiring: { canView: true, canEdit: true, canDelete: true },
    people: null,
    settings_company: null,
  };
  expect(await authorizeStaffHttpAccess({ ...input, pathname: "/api/admin/profession-documents", method: "GET" })).toEqual({ ok: true });
  state.grants = { hiring: null, people: { canView: true, canEdit: false, canDelete: false }, settings_company: null };
  expect(await authorizeStaffHttpAccess({ ...input, pathname: "/api/admin/profession-documents", method: "GET" })).toEqual({ ok: true });
  state.grants = { hiring: null, people: null, settings_company: { canView: true, canEdit: true, canDelete: false } };
  expect(await authorizeStaffHttpAccess({ ...input, pathname: "/api/admin/profession-documents", method: "PUT" })).toEqual({ ok: true });
  state.grants = { hiring: { canView: true, canEdit: false, canDelete: false }, people: null, settings_company: null };
  expect(await authorizeStaffHttpAccess({ ...input, pathname: "/api/admin/profession-documents", method: "PUT" })).toMatchObject({ ok: false, status: 403 });
  state.grants = { hiring: null, people: null, settings_company: null };
  expect(await authorizeStaffHttpAccess({ ...input, pathname: "/api/admin/profession-documents", method: "GET" })).toMatchObject({ ok: false, status: 403, detail: "Insufficient permission" });
});

it("blocks Staffing-only routes and APIs for SMB tenants while keeping Work Sites (/facilities) allowed", async () => {
  state.editionCategory = "SMB";
  expect(await authorizeStaffHttpAccess({ ...input, pathname: "/admin_recruiter/clients", method: "GET" })).toMatchObject({ ok: false, status: 403, code: "edition_gated" });
  expect(await authorizeStaffHttpAccess({ ...input, pathname: "/api/admin/clients", method: "GET" })).toMatchObject({ ok: false, status: 403, code: "edition_gated" });
  expect(await authorizeStaffHttpAccess({ ...input, pathname: "/api/admin/job-applications/app-1/msp-submission", method: "POST" })).toMatchObject({ ok: false, status: 403, code: "edition_gated" });
  expect(await authorizeStaffHttpAccess({ ...input, pathname: "/admin_recruiter/facilities", method: "GET" })).toEqual({ ok: true });
});

it("starts permission catalog reads while the fresh admin-flag lookup is pending (BUG-086)", async () => {
  let release!: (value: unknown) => void;
  state.godRead = new Promise(resolve => { release = resolve; });
  const pending = authorizeStaffHttpAccess(input);
  await vi.waitFor(() => expect(state.resourceRead).toBe(true));
  release({ data: { god_admin: false }, error: null });
  expect(await pending).toEqual({ ok: true });
});
it("fails closed if the concurrent admin-flag lookup fails", async () => {
  state.godRead = Promise.resolve({ data: null, error: { message: "offline" } });
  expect(await authorizeStaffHttpAccess(input)).toMatchObject({ ok: false, code: "unavailable" });
});

it("BUG-086 overlaps tenant edition and role checks without caching authorization", async () => {
 let release!: (result: unknown) => void; state.editionRead = new Promise(resolve => {release = resolve;});
 const pending = authorizeStaffHttpAccess(input);
 await vi.waitFor(() => expect(state.staffRolesRead).toBe(true));
 release({data: {category: "Staffing"}, error: null}); expect(await pending).toEqual({ok: true});
 state.editionRead = null; state.active = false; expect(await authorizeStaffHttpAccess(input)).toMatchObject({ok: false, status: 403});
});

it("BUG-086 begins access catalog loading while session-grant God Admin reads are pending", async () => {
 let release!: (value: unknown) => void; state.godRead = new Promise(resolve => {release = resolve;});
 const pending = loadSessionGrants({user: input.user});
 await vi.waitFor(() => expect(state.resourceRead).toBe(true));
 expect(state.profileReads).toBe(2);
 release({data: null, error: {message: "read unavailable"}});
 expect(await pending).toMatchObject({ok: false, code: "unavailable"});
});

it("starts tenant/resource grant reads while role resolution is pending", async () => {
  let release!: (value: unknown) => void;
  state.rolesPending = new Promise(resolve => { release = resolve; });
  const pending = authorizeStaffHttpAccess(input);
  await vi.waitFor(() => expect(state.grantRead).toBe(true));
  expect(state.filters).toContainEqual(["tenant_role_permissions", "tenant_id", tenantId]);
  release({ data: [{ key: "admin", storage_key: "admin", aliases: [] }], error: null });
  expect(await pending).toEqual({ ok: true });
});
it("does not use a different role's grant from the overlapping batch", async () => {
  state.foreignGrantOnly = true;
  expect(await authorizeStaffHttpAccess(input)).toMatchObject({ ok: false, status: 403 });
});
it("fails closed if the overlapping grant read fails", async () => {
  state.grantError = true;
  expect(await authorizeStaffHttpAccess(input)).toMatchObject({ ok: false, code: "unavailable" });
});

it("keeps a legitimate role authorized when a large grant batch is truncated", async () => {
  state.truncated = true; state.foreignGrantOnly = true;
  expect(await authorizeStaffHttpAccess(input)).toEqual({ ok: true });
  expect(state.filters).toContainEqual(["tenant_role_permissions", "role_key", "admin"]);
  expect(state.filters).toContainEqual(["tenant_role_permissions", "resource_key", "hiring"]);
});

it("starts a safe requested-tenant lookup while the independent profile read is pending", async () => {
  let release!: (value: unknown) => void;
  state.profile = new Promise(resolve => { release = resolve; });
  const pending = authorizeStaffHttpAccess({ ...input, tenantSlug: "tenant-a" });
  await vi.waitFor(() => expect(state.tenantRead).toBe(true));
  release({ data: { tenant_id: tenantId, role: "admin", is_active: true }, error: null });
  expect(await pending).toEqual({ ok: true });
  expect(state.filters).toContainEqual(["tenants", "is_active", true]);
});
it("rejects unsafe tenant slugs without querying the tenant catalog", async () => {
  expect(await authorizeStaffHttpAccess({ ...input, tenantSlug: "bad.slug" })).toMatchObject({ ok: false, status: 403 });
  expect(state.tenantRead).toBe(false);
});
