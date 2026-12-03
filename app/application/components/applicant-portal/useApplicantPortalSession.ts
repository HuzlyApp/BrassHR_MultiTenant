"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { applicantPortalApiPath } from "@/lib/applicant-portal/client-tenant";
import { portalPageRedirect, isCandidatePortalPath } from "@/lib/auth/portal-rbac";
import { getPortalAuthAccessToken } from "@/lib/supabase-applicant-browser";
import { applicationPath, withTenant } from "@/lib/tenant/with-tenant";
import type { ApplicantSession } from "@/app/application/components/applicant-portal/types";

export function useApplicantPortalAuthHeaders() {
  return useCallback(async () => {
    const token = await getPortalAuthAccessToken({ refreshIfExpiring: true });
    return token ? { Authorization: `Bearer ${token}` } : null;
  }, []);
}

export function useApplicantPortalSession() {
  const router = useRouter();
  const pathname = usePathname();
  const authHeaders = useApplicantPortalAuthHeaders();
  const [session, setSession] = useState<ApplicantSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let leaving = false;
    void (async () => {
      try {
        const headers = await authHeaders();
        if (!headers) {
          const tenant =
            typeof window !== "undefined"
              ? new URLSearchParams(window.location.search).get("tenant")
              : null;
          const isCandidate = isCandidatePortalPath(pathname);
          router.replace(withTenant(isCandidate ? "/candidate-signin" : "/worker-signin", tenant));
          return;
        }
        const res = await fetch(applicantPortalApiPath("/api/applicant-portal/session"), {
          headers,
          cache: "no-store",
        });
        const payload = (await res.json().catch(() => ({}))) as ApplicantSession & { error?: string };
        if (!res.ok) throw new Error(payload.error || "Could not load session.");
        if (!alive) return;
        const redirectTo = portalPageRedirect(pathname, payload.portalRole);
        if (redirectTo) {
          leaving = true;
          const tenant = new URLSearchParams(window.location.search).get("tenant");
          router.replace(applicationPath(redirectTo, tenant));
          return;
        }
        setSession(payload);
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : "Could not load session.");
      } finally {
        if (alive && !leaving) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [authHeaders, pathname, router]);

  return { session, loading, error, authHeaders };
}
