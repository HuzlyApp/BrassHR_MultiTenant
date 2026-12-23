import { createCacheTestWrapper } from "@/lib/caching/test-wrapper";
const render: typeof baseRender = (ui, options) => baseRender(ui, { wrapper: createCacheTestWrapper(), ...options });
// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render as baseRender, screen, waitFor } from "@testing-library/react";
import WorkersPage from "./WorkersPageClient";
import { defaultTenantBranding } from "@/lib/tenant/tenant-branding";
const mocks = vi.hoisted(() => ({ fetch: vi.fn(), edition: "staffing", params: new URLSearchParams(), router: { push: vi.fn(), replace: vi.fn() } }));
const exports = vi.hoisted(() => ({ csv: vi.fn(), xls: vi.fn() }));
vi.mock("./export-workers", () => ({ exportWorkersCsv: exports.csv, exportWorkersXls: exports.xls }));
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router, useSearchParams: () => mocks.params }));
vi.mock("@/app/components/tenant/TenantBrandingContext", () => ({ useTenantBranding: () => defaultTenantBranding() }));
vi.mock("@/lib/admin/hooks/use-staff-module-access", () => ({ useModulePermission: () => ({ canEdit: true, edition: mocks.edition }) }));
vi.mock("@/app/admin_recruiter/components/AdvancedSearchModal", () => ({ default: () => null }));
beforeEach(() => { mocks.edition = "staffing"; mocks.fetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ workers: [{ id: "new-worker", candidate_id: "candidate-a", first_name: "Onboarding", last_name: "Person", status: "new", location: "Carthage, TX" }, { id: "active-worker", candidate_id: "candidate-b", first_name: "Active", last_name: "Person", status: "active", created_at: new Date().toISOString() }] }) }); vi.stubGlobal("fetch", mocks.fetch); });
describe("worker directory states", () => {
  it("shows real departments with zero employees in SMB", async () => {
    mocks.edition = "smb";
    mocks.fetch.mockImplementation(async (url: string) => ({ ok: true, json: async () => url.includes("/departments") ? { departments: [{ id: "department-a", name: "Bakery" }] } : { workers: [] } }));
    render(<WorkersPage />);
    await waitFor(() => expect(screen.getByText("By Department").parentElement).toHaveTextContent("1"));
    expect(mocks.fetch).toHaveBeenCalledWith("/api/admin/employment-workers/departments", expect.objectContaining({ cache: "no-store" }));
    mocks.edition = "staffing";
  });
  it("offers the onboarding-gated applicant path and exports the filtered directory without selecting rows", async () => {
    render(<WorkersPage />);
    await waitFor(() => expect(screen.getAllByText("Onboarding Person").length).toBeGreaterThan(0));
    expect(screen.getByRole("link", { name: "Add worker from applicants" })).toHaveAttribute("href", "/admin_recruiter/applications");
    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(exports.csv).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ id: "new-worker" }), expect.objectContaining({ id: "active-worker" })]), undefined, false);
  });
  it("keeps metrics and explains an empty archived directory", async () => {
    render(<WorkersPage />);
    await waitFor(() => expect(screen.getAllByText("Onboarding Person").length).toBeGreaterThan(0));
    mocks.fetch.mockResolvedValue({ ok: true, json: async () => ({ workers: [] }) });
    fireEvent.click(screen.getByRole("button", { name: "Show archived workers" }));
    await waitFor(() => expect(screen.getAllByText("No archived workers yet.").length).toBeGreaterThan(0));
    expect(screen.getByText("Active Workers")).toBeInTheDocument();
    expect(screen.getByText("Includes workers still onboarding")).toBeInTheDocument();
  });
  it("loads an explicit archived directory view", async () => {
    render(<WorkersPage />);
    await waitFor(() => expect(screen.getAllByText("Onboarding Person").length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole("button", { name: "Show archived workers" }));
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledWith("/api/admin/employment-workers?directoryRole=worker&tab=all&archived=1", expect.objectContaining({ cache: "no-store" })));
    expect(screen.getByRole("button", { name: "Show current workers" })).toHaveAttribute("aria-pressed", "true");
  });

  it("exports selected workers as CSV and XLS from the bulk snackbar", async () => {
    render(<WorkersPage />);
    await waitFor(() => expect(screen.getAllByText("Onboarding Person").length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole("checkbox", { name: "Select Onboarding Person" })[0]);
    expect(screen.getByRole("status")).toHaveTextContent("1 worker selected");
    fireEvent.click(screen.getByRole("button", { name: "Export", exact: true }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Download CSV" }));
    expect(exports.csv).toHaveBeenCalledWith([expect.objectContaining({ id: "new-worker", name: "Onboarding Person" })], undefined, false);
    fireEvent.click(screen.getByRole("button", { name: "Export", exact: true }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Download XLS" }));
    expect(exports.xls).toHaveBeenCalledWith([expect.objectContaining({ id: "new-worker", name: "Onboarding Person" })], undefined, false);
  });
  it("opens the existing advanced filters from All Filters", async () => {
    render(<WorkersPage />);
    await waitFor(() => expect(screen.getAllByText("Onboarding Person").length).toBeGreaterThan(0));
    fireEvent.click(screen.getByTitle("All Filters"));
    expect(await screen.findByRole("dialog", { name: "Filters" })).toBeInTheDocument();
  });
  it("uses loading skeletons instead of empty rows and zero cards", () => {
    mocks.fetch.mockImplementation(() => new Promise(() => {}));
    render(<WorkersPage />);
    expect(screen.getByRole("status", { name: "Loading workers" })).toBeInTheDocument();
    expect(screen.getByLabelText("Loading Onboarding Workers")).toBeInTheDocument();
    expect(screen.queryByText("No workers found matching your filters.")).toBeNull();
  });
  it("matches the onboarding card to its status filter", async () => {
    render(<WorkersPage />);
    await waitFor(() => expect(screen.getAllByText("Onboarding Person").length).toBeGreaterThan(0));
    await waitFor(() => expect(screen.getByText("Onboarding Workers").parentElement).toHaveTextContent("1"));
    fireEvent.click(screen.getByRole("button", { name: /Status • All/ }));
    fireEvent.click(screen.getByRole("button", { name: "Onboarding", exact: true }));
    expect(screen.getAllByText("Onboarding Person")[0]).toBeInTheDocument();
    expect(screen.queryByText("Active Person")).toBeNull();
  });
});

it("keeps server workers visible on mount without repeating the directory request", async () => {
  render(<WorkersPage initialWorkers={[{ id: "seed-worker", candidate_id: "candidate-a", first_name: "Seeded", last_name: "Worker", status: "active" }] as never} />);
  expect((await screen.findAllByText("Seeded Worker")).length).toBeGreaterThan(0);
  expect(mocks.fetch.mock.calls.filter(([url]) => String(url).startsWith("/api/admin/employment-workers"))).toHaveLength(0);
});
it("loads archived rows through the API after starting with server workers", async () => {
  render(<WorkersPage initialWorkers={[]} />);
  fireEvent.click(screen.getByRole("button", { name: "Show archived workers" }));
  await waitFor(() => expect(mocks.fetch).toHaveBeenCalledWith("/api/admin/employment-workers?directoryRole=worker&tab=all&archived=1", expect.objectContaining({ cache: "no-store" })));
});
