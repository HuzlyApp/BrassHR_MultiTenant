import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import { facilityManagerApiDenial } from "./manager-api-boundary.server";
const state = vi.hoisted(() => ({ manager: true, client: false, revokedMembership: false, god: false, error: false }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ from: (table: string) => {
  const result = () => ({ data: table === "users" ? { role: state.client ? "client_portal" : state.manager ? "facility_manager" : "admin", god_admin: state.god } : state.revokedMembership ? [{ role: "facility_manager" }] : [], error: state.error ? {} : null });
  const q = { select: () => q, eq: () => q, in: () => q, limit: () => q, maybeSingle: async () => result(), then: (resolve: (v: unknown) => unknown) => Promise.resolve(result()).then(resolve) }; return q;
} }) }));
const user = { id: "actor" } as User;
beforeEach(() => { state.manager = true; state.client = false; state.revokedMembership = false; state.god = false; state.error = false; });
describe("legacy API facility manager isolation", () => {
  it.each(["/api/workers", "/api/v1/timesheets", "/api/tenant-onboarding/update", "/api/admin/header-search"])("denies %s", async path => {
    expect((await facilityManagerApiDenial(user, path, "GET"))?.status).toBe(403);
  });
  it("retains the boundary for suspended external memberships", async () => {
    state.manager = false; state.revokedMembership = true;
    expect((await facilityManagerApiDenial(user, "/api/workers", "GET"))?.status).toBe(403);
  });
  it("keeps internal users and required login endpoints working", async () => {
    expect(await facilityManagerApiDenial(user, "/api/auth/login-otp/verify", "POST")).toBeNull();
    state.manager = false;
    expect(await facilityManagerApiDenial(user, "/api/workers", "GET")).toBeNull();
  });
  it.each(["GET", "POST"])("allows verified session activity with %s", async method => {
    expect(await facilityManagerApiDenial(user, "/api/auth/session-activity", method)).toBeNull();
  });
  it("fails closed on authorization lookup errors", async () => {
    state.error = true;
    expect((await facilityManagerApiDenial(user, "/api/workers", "GET"))?.status).toBe(503);
  });
});

it.each(["/api/workers", "/api/admin/users", "/api/admin/header-search"])("denies internal data to Client logins: %s", async path => {
  state.client = true;
  expect((await facilityManagerApiDenial(user, path, "GET"))?.status).toBe(403);
});
it.each(["POST", "DELETE"])("keeps the Client portal read-only with %s", async method => {
  state.client = true;
  expect((await facilityManagerApiDenial(user, "/api/admin/facility-portal", method))?.status).toBe(403);
});
it("allows only the Client's scoped read surface", async () => {
  state.client = true;
  expect(await facilityManagerApiDenial(user, "/api/admin/facility-portal", "GET")).toBeNull();
});
