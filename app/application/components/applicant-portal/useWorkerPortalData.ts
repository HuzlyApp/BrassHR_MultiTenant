"use client";

import { useQuery } from "@tanstack/react-query";
import { useApplicantPortal } from "./ApplicantPortalProvider";

export function useWorkerPortalData<T>(path: string, enabled = true) {
  const { session, sessionReady, authHeaders } = useApplicantPortal();
  return useQuery<T>({
    queryKey: ["worker-portal", session?.applicant.tenantId, session?.applicant.id, path],
    enabled: enabled && !!session && sessionReady,
    retry: 1,
    staleTime: 30000,
    gcTime: 60000,
    queryFn: async ({ signal }) => {
      const headers = await authHeaders();
      if (!headers) throw new Error("Sign in again to continue.");
      const response = await fetch(
        path.startsWith("v1/") ? "/api/" + path : "/api/applicant-portal/" + path,
        { headers, signal, cache: "no-store" },
      );
      if (!response.ok) throw new Error("Could not load worker data.");
      return response.json();
    },
  });
}
