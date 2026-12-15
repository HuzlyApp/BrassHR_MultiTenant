import { beforeEach, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), scope: vi.fn(), publicBranding: vi.fn(), authBranding: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-tenant-slug": "foreign-tenant" }), cookies: async () => ({ get: () => ({ value: "foreign-cookie" }) }) }));
vi.mock("@/lib/auth/cached-staff-auth", () => ({ getCachedStaffApiSession: mocks.auth, getCachedStaffTenantScope: mocks.scope }));
vi.mock("@/lib/auth/cached-session-grants", () => ({ getCachedStaffAccessSeed: vi.fn() }));
vi.mock("@/lib/tenant/load-public-tenant-branding", () => ({ loadPublicTenantBranding: mocks.publicBranding, loadAuthTenantBranding: mocks.authBranding }));
vi.mock("@/lib/tenant/tenant-branding", () => ({ defaultTenantBranding: () => ({ companyName: "Brass HR" }) }));
vi.mock("@/lib/tenant/tenant-document-metadata", () => ({ buildTenantDocumentMetadata: (branding: { companyName: string }) => ({ title: branding.companyName }) }));
vi.mock("@/app/admin_recruiter/AdminRecruiterShell", () => ({ default: () => null }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => null }));
import { generateMetadata } from "./layout";
beforeEach(() => { vi.resetAllMocks(); mocks.auth.mockResolvedValue({ authUser: { id: "user-a" } }); mocks.scope.mockResolvedValue({ mode: "scoped", tenantId: "owned-tenant" }); mocks.publicBranding.mockResolvedValue({ companyName: "Owned workspace" }); mocks.authBranding.mockResolvedValue({ companyName: "Public login brand" }); });
it("uses the authenticated tenant instead of another tenant query/cookie in the initial title", async () => {
  expect(await generateMetadata()).toEqual({ title: "Owned workspace" });
  expect(mocks.publicBranding).toHaveBeenCalledWith({ tenantId: "owned-tenant" });
  expect(mocks.authBranding).not.toHaveBeenCalled();
});
it("keeps an unscoped authenticated page generic", async () => {
  mocks.scope.mockResolvedValue({ mode: "all" });
  expect(await generateMetadata()).toEqual({ title: "Brass HR" });
  expect(mocks.publicBranding).not.toHaveBeenCalled(); expect(mocks.authBranding).not.toHaveBeenCalled();
});
it("retains public login branding when there is no authenticated staff session", async () => {
  mocks.auth.mockResolvedValue(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
  expect(await generateMetadata()).toEqual({ title: "Public login brand" });
  expect(mocks.scope).not.toHaveBeenCalled(); expect(mocks.authBranding).toHaveBeenCalledOnce();
});
