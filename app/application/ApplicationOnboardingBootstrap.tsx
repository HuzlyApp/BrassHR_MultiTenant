"use client";

import { Suspense, useEffect, useLayoutEffect, useState } from "react";
import { LogIn } from "lucide-react";
import { TenantBrandingProvider } from "@/app/components/tenant/TenantBrandingContext";
import OnboardingConfigProvider from "@/app/components/onboarding/OnboardingConfigProvider";
import type { TenantBranding } from "@/lib/tenant/tenant-branding";
import {
  brandingFallbackForSlug,
  brandingShellGradient,
  brandingToCssVars,
  isTenantApplicantPortalSlug,
  tenantApplicantPanelLogoUrl,
} from "@/lib/tenant/tenant-branding";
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

function ApplicantSessionGateModal({
  branding,
  reason,
  error,
  signInHref,
  ownerEmail,
  onRestartError,
}: {
  branding: TenantBranding;
  reason?: string;
  error: string;
  signInHref?: string;
  ownerEmail?: string | null;
  onRestartError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [restartError, setRestartError] = useState<string | null>(null);
  const logoUrl = tenantApplicantPanelLogoUrl(branding);
  const companyName = branding.companyName?.trim() || "BrassHR";
  const needsSignIn =
    reason === "application_ownership" || reason === "sign_in_required";
  const isSessionConflict = reason === "application_session_conflict";
  const anonymousDisabled = /anonymous sign-in is not available/i.test(error);
  const title = needsSignIn
    ? "Sign in to continue this application"
    : isSessionConflict
      ? "Application already open"
      : "Could not start onboarding session";
  const shellStyle = {
    ...brandingToCssVars(branding),
    background: brandingShellGradient(branding),
  };

  const startFresh = () => {
    setBusy(true);
    setRestartError(null);
    void restartPublicApplyAsSomeoneElse().catch((err) => {
      setBusy(false);
      const message =
        err instanceof Error ? err.message : "Could not reset the application. Please try again.";
      setRestartError(message);
      onRestartError(message);
    });
  };

  const continueInThisTab = () => {
    setBusy(true);
    setRestartError(null);
    void (async () => {
      try {
        const reset = await fetch("/api/onboarding/session", { method: "DELETE" });
        if (!reset.ok) throw new Error("Could not clear the previous application session.");
        window.location.reload();
      } catch (err) {
        setBusy(false);
        const message =
          err instanceof Error ? err.message : "Could not continue in this tab. Please try again.";
        setRestartError(message);
      }
    })();
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex min-h-screen items-center justify-center p-4 sm:p-6"
      style={shellStyle}
    >
      <div className="absolute inset-0 bg-slate-950/35 backdrop-blur-[2px]" aria-hidden />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="applicant-session-gate-title"
        aria-describedby="applicant-session-gate-desc"
        className="relative z-10 w-full max-w-[440px] overflow-hidden rounded-2xl border border-white/70 bg-white shadow-[0_24px_64px_rgba(15,23,42,0.28)]"
      >
        <div
          className="h-1.5 w-full"
          style={{ background: "var(--brand-primary, #012352)" }}
          aria-hidden
        />

        <div className="px-6 pb-6 pt-7 sm:px-8 sm:pb-8 sm:pt-8">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logoUrl}
              alt={companyName}
              className="mb-5 h-9 w-auto max-w-[160px] object-contain"
            />
          ) : (
            <p className="mb-5 text-sm font-semibold tracking-wide text-slate-500">{companyName}</p>
          )}

          <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[color:var(--brand-primary,#012352)]/10 text-[color:var(--brand-primary,#012352)]">
            <LogIn className="h-5 w-5" aria-hidden />
          </div>

          <h1
            id="applicant-session-gate-title"
            className="text-xl font-semibold leading-snug tracking-tight text-slate-900 sm:text-[22px]"
          >
            {title}
          </h1>
          <p
            id="applicant-session-gate-desc"
            className="mt-2 text-sm leading-relaxed text-slate-600"
          >
            {error}
          </p>

          {needsSignIn && signInHref ? (
            <a
              href={signInHref}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[color:var(--brand-primary,#012352)] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:opacity-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--brand-primary,#012352)] focus-visible:ring-offset-2"
            >
              <LogIn className="h-4 w-4 shrink-0" aria-hidden />
              Sign in{ownerEmail ? ` as ${ownerEmail}` : ""}
            </a>
          ) : null}

          {isSessionConflict ? (
            <button
              type="button"
              disabled={busy}
              onClick={continueInThisTab}
              className="mt-6 inline-flex w-full items-center justify-center rounded-xl bg-[color:var(--brand-primary,#012352)] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:opacity-95 disabled:opacity-60"
            >
              {busy ? "Continuing…" : "Continue in this tab"}
            </button>
          ) : null}

          {anonymousDisabled ? (
            <p className="mt-6 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600">
              In Supabase Dashboard, enable Anonymous Sign-In (Authentication → Providers). Then
              refresh this page.
            </p>
          ) : null}

          {needsSignIn || isSessionConflict ? (
            <button
              type="button"
              disabled={busy}
              onClick={startFresh}
              className="mt-4 w-full text-center text-sm font-semibold text-[color:var(--brand-primary,#012352)] underline-offset-2 transition hover:underline disabled:opacity-60"
            >
              {busy ? "Starting new application…" : "Different person? Start a new application"}
            </button>
          ) : null}

          {restartError ? (
            <p role="alert" className="mt-3 text-center text-xs text-red-600">
              {restartError}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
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
    return (
      <TenantBrandingProvider branding={brand}>
        <ApplicantSessionGateModal
          branding={brand}
          reason={sessionErrorMeta?.reason}
          error={error}
          signInHref={sessionErrorMeta?.signInHref}
          ownerEmail={sessionErrorMeta?.ownerEmail}
          onRestartError={(message) => setError(message)}
        />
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
