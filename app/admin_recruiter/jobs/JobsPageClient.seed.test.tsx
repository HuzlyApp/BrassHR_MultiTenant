// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
const m = vi.hoisted(() => ({ fetch: vi.fn(), params: new URLSearchParams("view=all"), readCache: vi.fn(), edition: "staffing" as "staffing" | "smb" }));
vi.mock("next/navigation", () => ({ usePathname: () => "/admin_recruiter/jobs", useSearchParams: () => m.params, useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/app/components/tenant/TenantBrandingContext", () => ({ useTenantBranding: () => ({ primaryHex: "#E1AB26" }) }));
vi.mock("@/lib/admin/hooks/use-staff-module-access", () => ({ useStaffModuleAccess: () => ({ canEdit: () => true, canDelete: () => true, edition: m.edition }) }));
vi.mock("@/lib/admin/hooks/use-admin-header-data", () => ({ useAdminHeaderData: () => ({ userId: "staff", tenantId: "tenant" }) }));
vi.mock("@/lib/lists/staff-list-session-cache", () => ({ getStaffListCacheGeneration: () => 0, readJobsListCache: m.readCache, writeJobsListCache: vi.fn(), invalidateJobsListCache: vi.fn() }));
import Client from "./JobsPageClient";
beforeEach(() => { m.edition = "staffing"; m.params = new URLSearchParams("view=all"); m.fetch.mockReset(); m.readCache.mockReset(); m.fetch.mockResolvedValue({ ok: true, json: async () => ({ jobs: [], totalCandidateCount: 0 }) }); vi.stubGlobal("fetch", m.fetch); });
it("keeps fresh server jobs instead of applying an older browser cache", async () => {
  m.readCache.mockReturnValue({ rows: [{ id: "old", public_title: "Old cached job" }] });
  render(<Client initialData={{ jobs: [{ id: "job", public_title: "Seeded job", status: "open", created_at: "2026-12-16" }], totalCandidateCount: 2, tenantSlug: "tenant" }} />);
  expect((await screen.findAllByText("Seeded job")).length).toBeGreaterThan(0);
  expect(screen.queryByText("Old cached job")).toBeNull(); expect(m.readCache).not.toHaveBeenCalled();
  expect(m.fetch.mock.calls.filter(([url]) => url === "/api/admin/jobs")).toHaveLength(0);
});
it("uses the API if the server seed is unavailable", async () => {
  render(<Client />); await waitFor(() => expect(m.fetch).toHaveBeenCalledWith("/api/admin/jobs", { cache: "no-store" }));
});
it("ignores ?tab=msp on SMB tenants instead of showing an MSP empty state", async () => {
  m.edition = "smb";
  m.params = new URLSearchParams("view=all&tab=msp");
  render(<Client initialData={{ jobs: [{ id: "job", public_title: "SMB Cashier", status: "open", source_type: "Internal", created_at: "2026-12-16" }], totalCandidateCount: 1, tenantSlug: "smb", edition: "smb" }} />);
  expect((await screen.findAllByText("SMB Cashier")).length).toBeGreaterThan(0);
  expect(screen.queryByText("No MSP jobs to show.")).toBeNull();
});
