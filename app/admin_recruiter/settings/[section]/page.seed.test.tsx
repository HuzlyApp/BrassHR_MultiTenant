import { beforeEach, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
const m = vi.hoisted(() => ({ auth: vi.fn(), permission: vi.fn(), tenant: vi.fn(), load: vi.fn(), db: {} }));
vi.mock("@/lib/auth/cached-staff-auth", () => ({ getCachedStaffApiSession: m.auth }));
vi.mock("@/lib/auth/user-management", () => ({ requireUserManagement: m.permission }));
vi.mock("@/lib/jobs/tenant", () => ({ resolveStaffTenantId: m.tenant }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => m.db }));
vi.mock("@/lib/admin/load-role-list-data", () => ({ loadRoleListData: m.load }));
vi.mock("../SettingsSectionClient", () => ({ default: () => null }));
import Page from "./page";
const run = (section = "roles") => Page({ params: Promise.resolve({ section }) });
beforeEach(() => { vi.clearAllMocks(); m.auth.mockResolvedValue({ userId: "staff" }); m.permission.mockResolvedValue(null); m.tenant.mockResolvedValue("verified"); m.load.mockResolvedValue({ roles: [{ roleKey: "custom" }] }); });
it("requires the API's user-management view permission before loading roles", async () => {
  expect((await run()).props.initialRoles).toEqual([{ roleKey: "custom" }]);
  expect(m.permission).toHaveBeenCalledWith({ userId: "staff" }, "view");
  expect(m.load).toHaveBeenCalledWith(m.db, "verified");
});
it("does not seed denied sessions or denied user-management access", async () => {
  m.auth.mockResolvedValue(NextResponse.json({}, { status: 403 }));
  expect((await run()).props.initialRoles).toBeNull(); expect(m.load).not.toHaveBeenCalled();
  m.auth.mockResolvedValue({ userId: "staff" }); m.permission.mockResolvedValue(NextResponse.json({}, { status: 403 }));
  expect((await run()).props.initialRoles).toBeNull(); expect(m.load).not.toHaveBeenCalled();
});
it("does not load roles without a selected tenant or for unrelated settings", async () => {
  m.tenant.mockResolvedValue(null); expect((await run()).props.initialRoles).toBeNull();
  expect(m.load).not.toHaveBeenCalled(); vi.clearAllMocks(); await run("departments"); expect(m.auth).not.toHaveBeenCalled();
});
it("falls back to the client loader on database failure", async () => {
  const log = vi.spyOn(console, "warn").mockImplementation(() => {}); m.load.mockRejectedValue(Error("unavailable"));
  expect((await run()).props.initialRoles).toBeNull(); log.mockRestore();
});
