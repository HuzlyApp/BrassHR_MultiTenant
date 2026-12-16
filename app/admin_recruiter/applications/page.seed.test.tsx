import { beforeEach, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
const m = vi.hoisted(() => ({ auth: vi.fn(), scope: vi.fn(), external: vi.fn(), load: vi.fn(), db: {} }));
vi.mock("@/lib/auth/cached-staff-auth", () => ({ getCachedStaffApiSession: m.auth, getCachedStaffTenantScope: m.scope }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => m.db }));
vi.mock("@/lib/auth/external-users", () => ({ resolveExternalUserAccess: m.external }));
vi.mock("@/lib/admin/load-staff-application-page", () => ({ loadStaffApplicationPage: m.load }));
vi.mock("./JobApplicationsClient", () => ({ default: () => null }));
import Page from "./page";
beforeEach(() => {
  vi.clearAllMocks();
  m.auth.mockResolvedValue({ userId: "staff", authUser: { id: "staff" } });
  m.scope.mockResolvedValue({ mode: "scoped", tenantId: "verified-tenant" });
  m.external.mockResolvedValue({ isExternal: false });
  m.load.mockResolvedValue({ paged: true, applications: [{ id: "owned-application" }], total: 1 });
});
it("loads the initial page only with authenticated tenant scope", async () => {
  const result = await Page({ searchParams: Promise.resolve({}) });
  expect(m.load).toHaveBeenCalledWith(m.db, "verified-tenant", new URLSearchParams("page=1&pageSize=10&sort=evaluation&sortDir=desc"));
  expect(result.props.initialData.applications).toEqual([{ id: "owned-application" }]);
});
it("keeps filtered URLs on the existing client path", async () => {
  const result = await Page({ searchParams: Promise.resolve({ jobId: "selected-job" }) });
  expect(m.load).not.toHaveBeenCalled(); expect(result.props.initialData).toBeNull();
});
it("does not serialize unfiltered data for external users", async () => {
  m.external.mockResolvedValue({ isExternal: true });
  const result = await Page({ searchParams: Promise.resolve({}) });
  expect(m.load).not.toHaveBeenCalled(); expect(result.props.initialData).toBeNull();
});
it("does not load private rows for denied sessions or unscoped admins", async () => {
  m.auth.mockResolvedValue(NextResponse.json({ error: "Forbidden" }, { status: 403 }));
  expect((await Page({ searchParams: Promise.resolve({}) })).props.initialData).toBeNull();
  expect(m.scope).not.toHaveBeenCalled(); expect(m.load).not.toHaveBeenCalled();
  m.auth.mockResolvedValue({ userId: "staff", authUser: { id: "staff" } });
  m.scope.mockResolvedValue({ mode: "all" });
  expect((await Page({ searchParams: Promise.resolve({}) })).props.initialData).toBeNull();
  expect(m.load).not.toHaveBeenCalled();
});
it("falls back to the client path when scope checking is unavailable", async () => {
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  m.external.mockRejectedValue(Error("unavailable"));
  expect((await Page({ searchParams: Promise.resolve({}) })).props.initialData).toBeNull();
  expect(m.load).not.toHaveBeenCalled(); log.mockRestore();
});
