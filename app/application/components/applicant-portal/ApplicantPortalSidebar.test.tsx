// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ApplicantPortalSidebar } from "./ApplicantPortalSidebar";

const route = vi.hoisted(() => ({ pathname: "/application/applicant-dashboard/schedule" }));
vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useSearchParams: () => new URLSearchParams("tenant=testcompany&view=calendar"),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/app/admin_recruiter/components/SidebarNavIcon", () => ({ default: () => null }));
vi.mock("@/app/components/sidebar/SidebarSubmenuToggleIcon", () => ({ SidebarSubmenuToggleIcon: () => null }));
vi.mock("next/link", () => ({
  default: (props: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props} />,
}));
vi.mock("./ApplicantPortalProvider", () => ({ useApplicantPortal: () => ({}) }));
vi.mock("@/app/components/tenant/TenantBrandingContext", () => ({
  useTenantBranding: () => ({ companyName: "Test Company" }),
}));
vi.mock("@/lib/supabase-applicant-browser", () => ({ signOutPortalAuth: vi.fn() }));
vi.mock("@/lib/onboarding/restart-public-apply-session", () => ({ clearApplicantDeviceIdentity: vi.fn() }));

afterEach(cleanup);

it("links Dashboard to tenant home and marks it current only on the dashboard", () => {
  const close = vi.fn();
  const sidebar = () => <ApplicantPortalSidebar applicantName="Avery" mobileOpen onMobileClose={close} />;
  const { container, rerender } = render(sidebar());
  for (const marker of container.querySelectorAll(".worker-sidebar-active-indicator")) {
    expect(marker.parentElement).not.toHaveTextContent(/^Time$/);
  }
  const links = () => screen.getAllByRole("link", { name: "Dashboard" });
  for (const link of links()) {
    expect(link).toHaveAttribute("href", "/application/home?tenant=testcompany");
    expect(link).not.toHaveAttribute("aria-current");
  }
  const link = links()[0];
  link.addEventListener("click", event => event.preventDefault());
  fireEvent.click(link);
  expect(close).toHaveBeenCalledOnce();
  route.pathname = "/application/home";
  rerender(sidebar());
  expect(links()[0]).toHaveAttribute("aria-current", "page");
});
