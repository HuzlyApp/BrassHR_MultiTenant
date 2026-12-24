"use client";

import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { TenantBranding } from "@/lib/tenant/tenant-branding";
import {
  EMPTY_HIRE_JOURNEY_THEME,
  parseHireJourneyTheme,
  type HireJourneyThemeOverrides,
} from "@/lib/tenant/hire-journey-theme";
import { BRANDING_UPDATED_EVENT } from "@/lib/tenant/branding-events";
import { staffFetchInit } from "@/lib/staff-auth-headers";

export type EffectiveBrandingViewer = {
  godAdmin?: boolean;
  scoped?: boolean;
  tenantId?: string | null;
  tenantName?: string | null;
};

export type EffectiveBrandingPayload = {
  branding: TenantBranding;
  hireJourneyTheme: HireJourneyThemeOverrides;
  viewer: EffectiveBrandingViewer;
  debug?: Record<string, unknown>;
};

export function effectiveBrandingQueryKey(hostname?: string | null) {
  const host =
    hostname ??
    (typeof window !== "undefined" ? window.location.hostname.toLowerCase() : "server");
  return ["admin-effective-branding", host] as const;
}

export const EFFECTIVE_BRANDING_QUERY_KEY = effectiveBrandingQueryKey();

/** Apply fresh branding to the admin chrome cache without waiting for a refetch. */
export function patchEffectiveBrandingCache(
  queryClient: QueryClient,
  branding: TenantBranding,
  hireJourneyTheme?: HireJourneyThemeOverrides
): void {
  queryClient.setQueryData<EffectiveBrandingPayload>(
    effectiveBrandingQueryKey(typeof window !== "undefined" ? window.location.hostname : null),
    (prev) => ({
      branding,
      hireJourneyTheme:
        hireJourneyTheme ?? prev?.hireJourneyTheme ?? EMPTY_HIRE_JOURNEY_THEME,
      viewer: prev?.viewer ?? {},
      debug: prev?.debug,
    })
  );
}

export function patchHireJourneyThemeCache(
  queryClient: QueryClient,
  hireJourneyTheme: HireJourneyThemeOverrides
): void {
  queryClient.setQueryData<EffectiveBrandingPayload>(
    effectiveBrandingQueryKey(typeof window !== "undefined" ? window.location.hostname : null),
    (prev) => (prev ? { ...prev, hireJourneyTheme } : prev)
  );
}

export class BrandingRequestError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "BrandingRequestError";
    this.status = status;
    this.code = code;
  }
}

export async function fetchEffectiveBranding(): Promise<EffectiveBrandingPayload> {
  const res = await fetch("/api/admin/effective-branding", {
    ...(await staffFetchInit()),
    cache: "no-store",
  });
  if (!res.ok) {
    const errPayload = (await res.json().catch(() => ({}))) as {
      error?: string;
      detail?: string;
      code?: string;
    };
    throw new BrandingRequestError(
      errPayload.detail || `Branding request failed (${res.status})`,
      res.status,
      errPayload.code
    );
  }
  const payload = (await res.json()) as EffectiveBrandingPayload & { error?: string };
  if (!payload.branding) {
    throw new Error(payload.error || "Branding payload missing");
  }
  return {
    ...payload,
    hireJourneyTheme: parseHireJourneyTheme(payload.hireJourneyTheme),
  };
}

export function useEffectiveBranding(enabled = true) {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: effectiveBrandingQueryKey(
      typeof window !== "undefined" ? window.location.hostname : null
    ),
    queryFn: fetchEffectiveBranding,
    enabled,
    staleTime: 60_000,
    retry: (failureCount, err) => {
      if (err instanceof BrandingRequestError && (err.status === 401 || err.status === 403)) {
        return false;
      }
      return failureCount < 3;
    },
  });

  useEffect(() => {
    const handler = () => {
      void queryClient.invalidateQueries({
        queryKey: effectiveBrandingQueryKey(
          typeof window !== "undefined" ? window.location.hostname : null
        ),
      });
    };
    window.addEventListener(BRANDING_UPDATED_EVENT, handler);
    return () => window.removeEventListener(BRANDING_UPDATED_EVENT, handler);
  }, [queryClient]);

  return {
    branding: query.data?.branding ?? null,
    hireJourneyTheme: query.data?.hireJourneyTheme ?? EMPTY_HIRE_JOURNEY_THEME,
    viewer: query.data?.viewer ?? null,
    debug: query.data?.debug,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
