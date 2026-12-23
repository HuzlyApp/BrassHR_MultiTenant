import { createCacheTestWrapper } from "@/lib/caching/test-wrapper";
const render: typeof baseRender = (ui, options) => baseRender(ui, { wrapper: createCacheTestWrapper(), ...options });
// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render as baseRender, screen, waitFor } from "@testing-library/react";
import ClientsPage from "./ClientsPageClient";
const mocks = vi.hoisted(() => ({ fetch: vi.fn(), canManage: true }));
vi.mock("@/lib/admin/hooks/use-staff-module-access", () => ({ useModulePermission: () => ({ canEdit: mocks.canManage }) }));
vi.mock("@/app/admin_recruiter/components/DashboardPageLoader", () => ({ default: () => null }));
vi.mock("@/lib/supabase-browser", () => ({ supabaseBrowser: { from: () => {
  const query = { select: () => query, eq: () => query, order: () => query, then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve) };
  return query;
} } }));
beforeEach(() => { mocks.canManage = true; mocks.fetch.mockReset().mockImplementation(async (_url: unknown, options?: RequestInit) => ({ ok: options?.method !== "POST", json: async () => options?.method === "POST" ? { error: "Could not register this organization." } : { clients: [], total: 0 } })); vi.stubGlobal("fetch", mocks.fetch); });
describe("client organization form", () => {
  it("shows a named dialog and rejects an empty company name inline", async () => {
    render(<ClientsPage />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Add Client" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Add Client" }));
    expect(screen.getByRole("dialog", { name: "Add Client Organization" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Company Name"), { target: { value: "A".repeat(121) } });
    fireEvent.click(screen.getByRole("button", { name: "Create Client" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Company name must be 120 characters or fewer.");
    fireEvent.change(screen.getByLabelText("Company Name"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Client" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Company name is required.");
    expect(mocks.fetch.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
  });
  it("keeps create failures visible in the dialog", async () => {
    render(<ClientsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Add Client" }));
    fireEvent.change(screen.getByLabelText("Company Name"), { target: { value: "Test organization" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Client" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not register this organization.");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

it.each(["A", "<script>x</script> Client"])("rejects %s before sending a create request", async (name) => {
  render(<ClientsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Add Client" }));
  fireEvent.change(screen.getByLabelText("Company Name"), { target: { value: name } });
  fireEvent.click(screen.getByRole("button", { name: "Create Client" }));
  expect(screen.getByRole("alert")).toBeInTheDocument();
  expect(mocks.fetch.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
});

it("creates a client login and retries failures without creating another client organization", async () => {
  let failLogin = true;
  mocks.fetch.mockImplementation(async (url: string, options?: RequestInit) => ({ ok: !url.endsWith("/login") || !failLogin, json: async () => options?.method === "POST" ? url.endsWith("/login") ? { error: "Email is taken" } : { client: { id: "client-created" } } : { clients: [], total: 0 } }));
  render(<ClientsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Add Client" }));
  fireEvent.change(screen.getByLabelText("Company Name"), { target: { value: "New Client" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "Create client login" }));
  fireEvent.change(screen.getByLabelText("Client email"), { target: { value: "client@real-mail.test" } });
  fireEvent.change(screen.getByLabelText("Client password"), { target: { value: "StrongLogin!1234" } });
  fireEvent.click(screen.getByRole("button", { name: "Create Client" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Client created. Login setup failed");
  expect(screen.getByLabelText("Company Name")).toBeDisabled();
  failLogin = false;
  fireEvent.click(screen.getByRole("button", { name: "Retry client login" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(mocks.fetch.mock.calls.filter(([url, options]) => url === "/api/admin/clients" && options?.method === "POST")).toHaveLength(1);
  expect(mocks.fetch.mock.calls.filter(([url]) => String(url).endsWith("/login"))).toHaveLength(2);
});
it("hides login creation without User Management permission", async () => {
  mocks.canManage = false; render(<ClientsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Add Client" }));
  expect(screen.queryByRole("checkbox", { name: "Create client login" })).not.toBeInTheDocument();
});
