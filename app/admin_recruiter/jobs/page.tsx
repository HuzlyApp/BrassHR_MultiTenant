import { NextResponse } from "next/server";
import JobsPageClient, { type JobsInitialData } from "./JobsPageClient";
import { getCachedStaffApiSession, getCachedStaffTenantScope } from "@/lib/auth/cached-staff-auth";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { resolveExternalUserAccess } from "@/lib/auth/external-users";
import { isSmbTenant, redactStaffingJobFields } from "@/lib/tenant/smb-gating";
import { loadJobsListData } from "@/lib/admin/load-jobs-list-data";
import type { JobListRow } from "./render-job-list-cell";

export default async function AdminRecruiterJobsPage() {
  let initialData: JobsInitialData | null = null;
  try {
    const auth = await getCachedStaffApiSession();
    if (!(auth instanceof NextResponse)) {
      const scope = await getCachedStaffTenantScope(auth.authUser);
      const db = createServiceRoleClient();
      if (db && scope.mode === "scoped") {
        const [external, smb] = await Promise.all([
          resolveExternalUserAccess(db, scope.tenantId, auth.userId), isSmbTenant(db, scope.tenantId),
        ]);
        // External users retain the API's scope filter and audit path.
        if (!external.isExternal) {
          const data = await loadJobsListData(db, scope.tenantId);
          const jobs = smb ? data.jobs.map(job => redactStaffingJobFields(job as unknown as Record<string, unknown>)) : data.jobs;
          initialData = { ...data, jobs: jobs as unknown as JobListRow[], edition: smb ? "smb" : "staffing" };
        }
      }
    }
  } catch (error) {
    console.warn("[jobs] initial list unavailable", error);
  }
  return <JobsPageClient initialData={initialData} />;
}
