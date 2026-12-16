import { beforeEach, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
const m = vi.hoisted(() => ({ auth: vi.fn(), scope: vi.fn(), external: vi.fn(), load: vi.fn(), smb: vi.fn(), redact: vi.fn(), db: {} }));
vi.mock("@/lib/auth/cached-staff-auth", () => ({ getCachedStaffApiSession: m.auth, getCachedStaffTenantScope: m.scope }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => m.db }));
vi.mock("@/lib/auth/external-users", () => ({ resolveExternalUserAccess: m.external }));
vi.mock("@/lib/admin/load-jobs-list-data", () => ({ loadJobsListData: m.load }));
vi.mock("@/lib/tenant/smb-gating", () => ({ isSmbTenant: m.smb, redactStaffingJobFields: m.redact }));
vi.mock("./JobsPageClient", () => ({ default: () => null }));
import Page from "./page";
beforeEach(() => {
  vi.clearAllMocks(); m.auth.mockResolvedValue({ userId: "staff", authUser: { id: "staff" } });
  m.scope.mockResolvedValue({ mode: "scoped", tenantId: "verified-tenant" });
  m.external.mockResolvedValue({ isExternal: false }); m.smb.mockResolvedValue(false);
  m.load.mockResolvedValue({ jobs: [{ id: "job" }], tenantSlug: "verified", totalCandidateCount: 2 });
  m.redact.mockReturnValue({ id: "job", public_title: "redacted" });
});
it("loads the list only with a verified staff tenant", async () => {
  expect((await Page()).props.initialData.jobs).toEqual([{ id: "job" }]);
  expect(m.load).toHaveBeenCalledWith(m.db, "verified-tenant");
});
it("redacts staffing fields before serializing SMB data", async () => {
  m.smb.mockResolvedValue(true);
  expect((await Page()).props.initialData.jobs).toEqual([{ id: "job", public_title: "redacted" }]);
  expect(m.redact).toHaveBeenCalledWith({ id: "job" });
});
it("keeps external users on the API scope and audit path", async () => {
  m.external.mockResolvedValue({ isExternal: true });
  expect((await Page()).props.initialData).toBeNull(); expect(m.load).not.toHaveBeenCalled();
});
it("does not load denied or unscoped sessions", async () => {
  m.auth.mockResolvedValue(NextResponse.json({}, { status: 403 }));
  expect((await Page()).props.initialData).toBeNull(); expect(m.load).not.toHaveBeenCalled();
  m.auth.mockResolvedValue({ userId: "staff", authUser: { id: "staff" } }); m.scope.mockResolvedValue({ mode: "all" });
  expect((await Page()).props.initialData).toBeNull(); expect(m.load).not.toHaveBeenCalled();
});
it("falls back if external scope is unavailable", async () => {
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  m.external.mockRejectedValue(Error("unavailable"));
  expect((await Page()).props.initialData).toBeNull(); expect(m.load).not.toHaveBeenCalled(); log.mockRestore();
});
