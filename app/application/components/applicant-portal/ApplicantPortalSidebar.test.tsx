// @vitest-environment happy-dom
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApplicantPortalSidebar } from "./ApplicantPortalSidebar";

const mockReplace = vi.fn();
const mockSignOut = vi.fn().mockResolvedValue({ error: null });
let mockPathname = "/application/candidate/jobs";

vi.mock("next/image", () => ({
  default: (props: any) => <img {...props} alt={props.alt || "mocked-image"} />,
}));

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams("tenant=test-tenant"),
}));

vi.mock("@/app/components/tenant/TenantBrandingContext", () => ({
  useTenantBranding: () => ({ slug: "test-tenant", primaryHex: "#0066cc" }),
}));

vi.mock("./ApplicantPortalProvider", () => ({
  useApplicantPortal: () => ({ profilePhotoUrl: null }),
}));

vi.mock("@/lib/supabase-browser", () => ({
  supabaseBrowser: {
    auth: {
      signOut: () => mockSignOut(),
    },
  },
}));

vi.mock("@/lib/onboarding/restart-public-apply-session", () => ({
  clearApplicantDeviceIdentity: vi.fn().mockResolvedValue(undefined),
}));

describe("ApplicantPortalSidebar Sign-out", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects to /candidate-signin when signing out from a candidate portal path", async () => {
    mockPathname = "/application/candidate/jobs";
    render(<ApplicantPortalSidebar applicantName="Jane Doe" />);

    const signOutButtons = screen.getAllByTitle("Sign out");
    expect(signOutButtons.length).toBeGreaterThan(0);

    fireEvent.click(signOutButtons[0]);
    await vi.waitFor(() => {
      expect(mockSignOut).toHaveBeenCalledTimes(1);
      expect(mockReplace).toHaveBeenCalledWith("/candidate-signin?tenant=test-tenant");
    });
  });

  it("redirects to /worker-signin when signing out from a worker portal path", async () => {
    mockPathname = "/application/home";
    render(<ApplicantPortalSidebar applicantName="John Worker" />);

    const signOutButtons = screen.getAllByTitle("Sign out");
    expect(signOutButtons.length).toBeGreaterThan(0);

    fireEvent.click(signOutButtons[0]);
    await vi.waitFor(() => {
      expect(mockSignOut).toHaveBeenCalledTimes(1);
      expect(mockReplace).toHaveBeenCalledWith("/worker-signin?tenant=test-tenant");
    });
  });
});
