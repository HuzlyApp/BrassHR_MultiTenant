// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
const m = vi.hoisted(() => ({ fetch: vi.fn(), params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/admin_recruiter/applications", useSearchParams: () => m.params, useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/app/components/tenant/TenantBrandingContext", () => ({ useTenantBranding: () => ({ primaryHex: "#E1AB26" }) }));
vi.mock("@/lib/admin/hooks/use-staff-module-access", () => ({ useSeededTenantEdition: () => "staffing", useModulePermission: () => ({ canView: true, canEdit: true, canDelete: true }) }));
vi.mock("@/lib/admin/hooks/use-admin-header-data", () => ({ useAdminHeaderData: () => ({ userId: "staff", displayName: "QA" }) }));
vi.mock("./MatchAnalysisModelSelect", () => ({ useMatchAnalysisProvider: () => ["openai", vi.fn()] }));
import Client from "./JobApplicationsClient";
beforeEach(() => {
  m.params = new URLSearchParams(); m.fetch.mockReset();
  m.fetch.mockResolvedValue({ ok: true, json: async () => ({ statuses: [], lanes: [], jobs: [], applications: [], total: 0, paged: true }) });
  vi.stubGlobal("fetch", m.fetch);
});
it("preserves server rows through mount without repeating the list request", async () => {
  render(<Client initialData={{ applications: [{ id: "seed", status: "New", worker: { first_name: "Seeded", last_name: "Applicant" }, created_at: "2026-12-16", job_requisition_id: "job" }], paged: true, total: 1 }} />);
  expect((await screen.findAllByText("Seeded Applicant")).length).toBeGreaterThan(0);
  await waitFor(() => expect(screen.queryByLabelText("Loading applicants")).toBeNull());
  expect(m.fetch.mock.calls.filter(([url]) => String(url).startsWith("/api/admin/job-applications?"))).toHaveLength(0);
});
it("uses the API when the server could not seed a page", async () => {
  render(<Client />);
  await waitFor(() => expect(m.fetch.mock.calls.some(([url]) => String(url).startsWith("/api/admin/job-applications?"))).toBe(true));
});

it("fetches new results after changing the initial search", async () => {
  render(<Client initialData={{ applications: [], paged: true, total: 0 }} />);
  fireEvent.change(screen.getByPlaceholderText("Search applicant"), { target: { value: "changed" } });
  await waitFor(() => expect(m.fetch.mock.calls.some(([url]) => String(url).includes("q=changed"))).toBe(true));
});
