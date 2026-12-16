import { NextResponse } from "next/server";
import JobApplicationsClient, { type ApplicationsInitialData } from "./JobApplicationsClient";
import { getCachedStaffApiSession, getCachedStaffTenantScope } from "@/lib/auth/cached-staff-auth";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { resolveExternalUserAccess } from "@/lib/auth/external-users";
import { loadStaffApplicationPage } from "@/lib/admin/load-staff-application-page";

export default async function JobApplicationsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  let initialData: ApplicationsInitialData | null = null;
  const params = await searchParams;
  // Filtered URLs retain the client loader, including status aliases and local timezone handling.
  if (!Object.values(params).some(value => value !== undefined)) {
    try {
      const auth = await getCachedStaffApiSession();
      if (!(auth instanceof NextResponse)) {
        const scope = await getCachedStaffTenantScope(auth.authUser);
        const db = createServiceRoleClient();
        if (db && scope.mode === "scoped") {
          const external = await resolveExternalUserAccess(db, scope.tenantId, auth.userId);
          // External access uses the API's existing scope filtering and audit path.
          if (!external.isExternal) {
            initialData = await loadStaffApplicationPage(db, scope.tenantId,
              new URLSearchParams("page=1&pageSize=10&sort=evaluation&sortDir=desc"));
          }
        }
      }
    } catch (error) {
      console.warn("[applications] initial page unavailable", error);
    }
  }
  return <JobApplicationsClient initialData={initialData} />;
}
