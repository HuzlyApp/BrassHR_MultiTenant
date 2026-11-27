"use client";

import { Suspense, useEffect, useLayoutEffect, useState } from "react";
import { TenantBrandingProvider } from "@/app/components/tenant/TenantBrandingContext";
import OnboardingConfigProvider from "@/app/components/onboarding/OnboardingConfigProvider";
import type { TenantBranding } from "@/lib/tenant/tenant-branding";
import { brandingFallbackForSlug, isTenantApplicantPortalSlug } from "@/lib/tenant/tenant-branding";
import { applyBrandingHead } from "@/lib/tenant/apply-branding-head";
import { DRAFT_PREVIEW_APPLICANT_ID, isOnboardingDraftPreview } from "@/lib/onboarding/is-draft-preview";
import { persistOnboardingSlugCookie } from "@/lib/tenant/client-onboarding-slug";
import {
  buildTenantBrandingApiUrl,
  resolveTenantSlugForClient,
} from "@/lib/tenant/resolve-tenant-context";
import { getScopedApplicantId, setScopedApplicantId } from "@/lib/tenant/scoped-storage";
import { ApplicantSessionProvider } from "@/lib/onboarding/applicant-session-context";
import { restartPublicApplyAsSomeoneElse } from "@/lib/onboarding/restart-public-apply-session";
import type { ApplicantBootstrapResult } from "@/lib/onboarding/ensure-applicant-auth";

function shouldOfferApplyAsSomeoneElse(
  pathname: string,
  search: string,
  resumedPriorIdentity: boolean
): boolean {
  if (!resumedPriorIdentity) return false;
  if (isOnboardingDraftPreview(search)) return false;
  if (
    pathname.startsWith("/application/applicant-dashboard") ||
    pathname.startsWith("/application/home") ||
    pathname.startsWith("/application/candidate") ||
    pathname.startsWith("/application/application-status")
  ) {
    return false;
  }
  if (!pathname.startsWith("/application")) return false;
  const params = new URLSearchParams(search);
  if (params.get("applicationId")?.trim()) return false;
  return Boolean(params.get("job_token")?.trim() || params.get("jobToken")?.trim());
}

function ApplicantApplyAsSomeoneElseBanner({
  resumedPriorIdentity,
}: {
  resumedPriorIdentity: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [restartError, setRestartError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setVisible(
      shouldOfferApplyAsSomeoneElse(
        window.location.pathname,
        window.location.search,
        resumedPriorIdentity
      )
    );
  }, [resumedPriorIdentity]);

  if (!visible) return null;

  return (
    <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs text-amber-950 sm:text-sm">
      <span className="font-medium">Applying for this job.</span>{" "}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void restartPublicApplyAsSomeoneElse().catch(() => { setBusy(false); setRestartError("Could not reset the application. Please try again."); });
        }}
        className="font-semibold text-[color:var(--brand-primary)] underline-offset-2 hover:underline disabled:opacity-60"
      >
        Not you? Apply as someone else
      </button>
      {restartError ? <p role="alert" className="mt-1">{restartError}</p> : null}
    </div>
  );
}

function resolveBootstrapSlug(): string | null {
  if (typeof window === "undefined") return null;
  return resolveTenantSlugForClient(window.location.search, {
    path: window.location.pathname,
  }).slug;
}

function readApplicantIdOrPreview(): string {
  if (isOnboardingDraftPreview(window.location.search)) {
    return DRAFT_PREVIEW_APPLICANT_ID;
  }
  return getScopedApplicantId() || "";
}

/**
 * Runs before onboarding pages mount so `worker.user_id` FK to `auth.users` is satisfied,
 * and applies tenant-aware branding (`?tenant=slug`, onboarding slug cookie).
 */
export default function ApplicationOnboardingBootstrap({ children }: { children: React.ReactNode }) {
  const [error, setError] = useState<string | null>(null);
  const [sessionErrorMeta, setSessionErrorMeta] = useState<{
    reason?: string;
    signInHref?: string;
    ownerEmail?: string | null;
  } | null>(null);
  const [brand, setBrand] = useState<TenantBranding>(() => brandingFallbackForSlug(null));
  const [brandingReady, setBrandingReady] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [resumedPriorIdentity, setResumedPriorIdentity] = useState(false);

  useEffect(() => {
    let alive = true;

    void (async () => {
      try {
        const resolved = resolveTenantSlugForClient(window.location.search, {
          path: window.location.pathname,
        });
        const slug = resolved.slug;
        const tenantPortal = isTenantApplicantPortalSlug(slug);
        if (slug) persistOnboardingSlugCookie(slug);

        if (alive && !tenantPortal) {
          setBrand(brandingFallbackForSlug(slug));
          setBrandingReady(true);
        }

        const brandingUrl = buildTenantBrandingApiUrl(resolved);

        const brandingPromise = fetch(brandingUrl, { cache: "no-store" })
          .then(async (tenantRes) => {
            if (!alive || !tenantRes?.ok) return null;
            const payload = (await tenantRes.json()) as { branding?: TenantBranding };
            return payload.branding ?? null;
          })
          .catch(() => null)
          .then((resolved) => {
            if (!alive || !resolved) return;
            setBrand(resolved);
          });

        const skipApplicantAuth =
          window.location.pathname.startsWith("/application/applicant-dashboard") ||
          window.location.pathname.startsWith("/application/home") ||
          window.location.pathname.startsWith("/application/candidate") ||
          isOnboardingDraftPreview(window.location.search);

        if (skipApplicantAuth && isOnboardingDraftPreview(window.location.search)) {
          setScopedApplicantId(DRAFT_PREVIEW_APPLICANT_ID);
        }

        const authPromise: Promise<ApplicantBootstrapResult | { applicantId: string }> =
          skipApplicantAuth
            ? Promise.resolve({
                applicantId: readApplicantIdOrPreview(),
                resumedPriorIdentity: false,
              })
            : (async () => {
                const { ensureApplicantMatchesAuthSession } = await import(
                  "@/lib/onboarding/ensure-applicant-auth"
                );
                return ensureApplicantMatchesAuthSession();
              })();

        await brandingPromise;

        const authResult = await authPromise;
        if (!alive) return;

        if (authResult && "error" in authResult) {
          setError(authResult.error);
          setSessionErrorMeta({
            reason: "reason" in authResult ? authResult.reason : undefined,
            signInHref: "signInHref" in authResult ? authResult.signInHref : undefined,
            ownerEmail: "ownerEmail" in authResult ? authResult.ownerEmail : undefined,
          });
        } else {
          setResumedPriorIdentity(
            "resumedPriorIdentity" in authResult
              ? Boolean(authResult.resumedPriorIdentity)
              : false
          );
          setSessionReady(true);
        }
      } catch (e) {
        if (alive)
          setError(e instanceof Error ? e.message : "Could not start applicant session.");
      } finally {
        if (alive) {
          setSessionLoading(false);
          setBrandingReady(true);
        }
      }
    })();

    return () => {
      alive = false;
    };
  }, []);

  useLayoutEffect(() => {
    if (brandingReady) {
      applyBrandingHead(brand);
    }
  }, [
    brandingReady,
    brand.slug,
    brand.companyName,
    brand.logoUrl,
    brand.faviconUrl,
  ]);

  if (error) {
    const ownership = sessionErrorMeta?.reason === "application_ownership" || sessionErrorMeta?.reason === "sign_in_required";
    return (
      <TenantBrandingProvider branding={brand}>
        <div className="mx-auto max-w-lg p-8 text-center text-sm text-red-700">
          <p className="font-medium">
            {ownership ? "Sign in to continue this application" : "Could not start onboarding session"}
          </p>
          <p className="mt-2 text-gray-700">{error}</p>
          {ownership && sessionErrorMeta?.signInHref ? (
            <a
              href={sessionErrorMeta.signInHref}
              className="mt-4 inline-flex rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              Sign in{sessionErrorMeta.ownerEmail ? ` as ${sessionErrorMeta.ownerEmail}` : ""}
            </a>
          ) : (
            <p className="mt-4 text-xs text-gray-500">
              In Supabase Dashboard, enable Anonymous Sign-In (Authentication → Providers). Then refresh
              this page.
            </p>
          )}
          {sessionErrorMeta?.reason === "sign_in_required" ? (
            <button type="button" className="mt-4 block text-sm font-semibold underline" onClick={() => { void restartPublicApplyAsSomeoneElse().catch((err) => setError(err instanceof Error ? err.message : "Please try again.")); }}>
              Different person? Start a new application
            </button>
          ) : null}
        </div>
      </TenantBrandingProvider>
    );
  }

  if (!brandingReady) {
    return <div className="min-h-screen bg-white" aria-hidden="true" />;
  }

  return (
    <TenantBrandingProvider branding={brand}>
      <ApplicantSessionProvider value={{ sessionReady, sessionLoading }}>
        {sessionReady ? (
          <ApplicantApplyAsSomeoneElseBanner resumedPriorIdentity={resumedPriorIdentity} />
        ) : null}
        <Suspense fallback={null}>
          <OnboardingConfigProvider>{children}</OnboardingConfigProvider>
        </Suspense>
      </ApplicantSessionProvider>
    </TenantBrandingProvider>
  );
}
