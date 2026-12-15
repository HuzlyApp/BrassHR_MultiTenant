// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AdminRecruiterSidebar } from "./AdminRecruiterSidebar";
import { defaultTenantBranding } from "@/lib/tenant/tenant-branding";
vi.mock("next/navigation", () => ({usePathname: () => "/admin_recruiter/home", useRouter: () => ({push: vi.fn(), prefetch: vi.fn()})}));
vi.mock("@/app/components/tenant/TenantBrandingContext", () => ({useTenantBranding: () => defaultTenantBranding()}));
vi.mock("@/app/admin_recruiter/hooks/useAccountData", () => ({useAccountData: () => ({user: null, profile: null, organization: null})}));
vi.mock("@/lib/admin/hooks/use-admin-header-data", () => ({ADMIN_HEADER_DATA_QUERY_KEY: ["admin-header-data"], useAdminHeaderData: () => ({userId: null, roleLabel: null})}));
vi.mock("@/lib/admin/hooks/use-effective-branding", () => ({useEffectiveBranding: () => ({viewer: null})}));
vi.mock("@/lib/admin/hooks/use-staff-module-access", () => ({useStaffModuleAccess: () => ({viewKeySet: new Set(["*"]), edition: "staffing"}), clearStaffAccessCache: vi.fn()}));
vi.mock("./SidebarNavIcon", () => ({default: () => null}));
vi.mock("./StaffProfileAvatar", () => ({StaffProfileAvatar: () => null}));
function mount(open: boolean, close = vi.fn()) {
  return render(<QueryClientProvider client={new QueryClient()}><AdminRecruiterSidebar isMobileOpen={open} onMobileClose={close} collapsed /></QueryClientProvider>);
}
it("does not leave the offscreen navigation drawer focusable when closed (BUG-148)", () => {
  mount(false);
  expect(screen.queryByRole("dialog", {name: "Navigation"})).toBeNull();
});
it("uses one scrollable phone drawer and closes it with Escape (BUG-148)", () => {
  const close = vi.fn(); mount(true, close);
  const drawer = screen.getByRole("dialog", {name: "Navigation"});
  expect(drawer.firstElementChild).toHaveClass("overflow-y-auto");
  expect(drawer.querySelector("nav")).toHaveClass("shrink-0");
  expect(drawer.querySelector("nav")).not.toHaveClass("overflow-y-auto");
  fireEvent.keyDown(window, {key: "Escape"});
  expect(close).toHaveBeenCalledOnce();
});

it("uses the existing navigation for assigned facilities without showing broad staff grants", () => {
  render(<QueryClientProvider client={new QueryClient()}><AdminRecruiterSidebar facilityManager /></QueryClientProvider>);
  expect(screen.getAllByRole("link", { name: "Facilities" }).every(link => link.getAttribute("href") === "/admin_recruiter/facilities")).toBe(true);
  expect(screen.queryByRole("link", { name: "Settings" })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Hiring" })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "People" })).not.toBeInTheDocument();
  expect(screen.getAllByText("Facility Manager").length).toBeGreaterThan(0);
  expect(screen.getAllByRole("button", { name: "Logout" }).length).toBeGreaterThan(0);
});

it("gives a Client only Dashboard navigation despite broad cached staff grants", () => {
  render(<QueryClientProvider client={new QueryClient()}><AdminRecruiterSidebar facilityManager clientPortal /></QueryClientProvider>);
  expect(screen.getAllByRole("link", { name: "Dashboard", exact: true }).every(link => link.getAttribute("href") === "/admin_recruiter/clients")).toBe(true);
  expect(screen.queryByRole("link", { name: "Hiring" })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Facilities", exact: true })).not.toBeInTheDocument();
  expect(screen.getAllByText("Client").length).toBeGreaterThan(0);
});
