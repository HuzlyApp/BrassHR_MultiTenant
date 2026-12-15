"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { TenantBrandingProvider } from "@/app/components/tenant/TenantBrandingContext";
import { prefetchSidebarIconMarkups } from "@/lib/sidebar/sidebar-icon-markup";
import {
  BrandingRequestError,
  useEffectiveBranding,
} from "@/lib/admin/hooks/use-effective-branding";
import { recruiterLogoutLoginHref } from "@/lib/auth/recruiter-sign-in";

/**
 * Hydrates recruiter admin chrome with the scoped tenant branding (effective tenant —
 * recruiter home tenant or god-admin cookie). UI stays hidden until the API responds
 * so default Brass HR chrome never flashes.
 */
export function AdminTenantBrandingProvider({ children, initialBranding, liveInitialBranding }: { children: ReactNode; initialBranding?: import("@/lib/tenant/tenant-branding").TenantBranding; liveInitialBranding?: import("@/lib/tenant/tenant-branding").TenantBranding }) {
  if (initialBranding) return <TenantBrandingProvider branding={initialBranding}>{children}</TenantBrandingProvider>;
  return <ResolvedAdminTenantBrandingProvider initialBranding={liveInitialBranding}>{children}</ResolvedAdminTenantBrandingProvider>;
}

function ResolvedAdminTenantBrandingProvider({ children, initialBranding }: { children: ReactNode; initialBranding?: import("@/lib/tenant/tenant-branding").TenantBranding }) {
  const router = useRouter();
  const { branding, isLoading, isError, error, refetch } = useEffectiveBranding();

  const authFailure =
    error instanceof BrandingRequestError &&
    (error.status === 401 ||
      error.code === "VERIFICATION_REQUIRED" ||
      error.code === "anonymous_session");

  useEffect(() => {
    if (branding?.primaryHex) {
      void prefetchSidebarIconMarkups(branding.primaryHex).catch(() => {});
    }
  }, [branding?.primaryHex]);

  useEffect(() => {
    if (isError && authFailure) {
      router.replace(recruiterLogoutLoginHref());
    }
  }, [isError, authFailure, router]);

  if (isLoading && initialBranding) {
    return <TenantBrandingProvider branding={initialBranding}>{children}</TenantBrandingProvider>;
  }

  if (isLoading || (isError && authFailure)) {
    return <div className="min-h-screen bg-[#F4F4F4]" aria-hidden="true" />;
  }

  if (isError || !branding) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F3F5F5] px-6">
        <div className="max-w-sm rounded-lg border border-[#E5E7EB] bg-white p-6 text-center shadow-sm">
          <p className="text-sm font-medium text-[#0F172A]">Could not load your workspace</p>
          <p className="mt-2 text-sm text-[#64748B]">
            {error instanceof Error ? error.message : "Please try again."}
          </p>
          <div className="mt-4 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => void refetch()}
              className="inline-flex h-10 items-center justify-center rounded-full bg-[#012352] px-5 text-sm font-medium text-white"
            >
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <TenantBrandingProvider branding={branding}>{children}</TenantBrandingProvider>;
}
