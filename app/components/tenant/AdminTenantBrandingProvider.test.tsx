// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ current: {branding: null as any, isLoading: true, isError: false, error: null, refetch: vi.fn()}, replace: vi.fn() }));
vi.mock("next/navigation", () => ({useRouter: () => ({replace: mocks.replace})}));
vi.mock("@/lib/admin/hooks/use-effective-branding", () => ({useEffectiveBranding: () => mocks.current, BrandingRequestError: class extends Error {status = 0} }));
vi.mock("@/lib/sidebar/sidebar-icon-markup", () => ({prefetchSidebarIconMarkups: vi.fn(async () => {})}));
vi.mock("./TenantBrandingContext", () => ({TenantBrandingProvider: ({branding, children}: any) => <div><p>{branding.companyName}</p>{children}</div>}));
import { AdminTenantBrandingProvider } from "./AdminTenantBrandingProvider";
afterEach(cleanup);
it("renders the server-scoped workspace while branding refreshes, then applies the refreshed branding", () => {
 mocks.current = {branding: null, isLoading: true, isError: false, error: null, refetch: vi.fn()};
 const view = render(<AdminTenantBrandingProvider liveInitialBranding={{companyName: "Server workspace"} as any}><p>Workspace content</p></AdminTenantBrandingProvider>);
 expect(screen.getByText("Server workspace")).toBeInTheDocument(); expect(screen.getByText("Workspace content")).toBeInTheDocument();
 mocks.current = {...mocks.current, isLoading: false, branding: {companyName: "Updated workspace"}};
 view.rerender(<AdminTenantBrandingProvider liveInitialBranding={{companyName: "Server workspace"} as any}><p>Workspace content</p></AdminTenantBrandingProvider>);
 expect(screen.getByText("Updated workspace")).toBeInTheDocument(); expect(screen.queryByText("Server workspace")).toBeNull();
});
it("keeps the existing loading guard when no trusted initial branding exists", () => {
 mocks.current = {branding: null, isLoading: true, isError: false, error: null, refetch: vi.fn()};
 render(<AdminTenantBrandingProvider><p>Workspace content</p></AdminTenantBrandingProvider>);
 expect(screen.queryByText("Workspace content")).toBeNull();
});
