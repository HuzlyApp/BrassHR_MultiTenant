"use client";

import { useQuery } from "@tanstack/react-query";
import { effectiveBrandingQueryKey, fetchEffectiveBranding } from "@/lib/admin/hooks/use-effective-branding";

export function useEffectiveAdminTenantId(enabled = true) {
  const query = useQuery({
    queryKey: effectiveBrandingQueryKey(),
    queryFn: fetchEffectiveBranding,
    select: (data) => data.viewer?.tenantId ?? data.branding?.id ?? null,
    enabled,
    staleTime: 60_000,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  });

  return {
    tenantId: query.data ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
