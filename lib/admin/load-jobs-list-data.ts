import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { listInternalJobs } from "@/lib/jobs/service";
import { countApplicantListProfiles } from "@/lib/workers/count-unique-active-candidate-profiles";

/** The tenant must come from the verified staff session. Edition/external redaction remains with callers. */
export async function loadJobsListData(db: SupabaseClient, tenantId: string,
  filters: Parameters<typeof listInternalJobs>[2] = {}) {
  const [jobs, tenantResult, totalCandidateCount] = await Promise.all([
    listInternalJobs(db, tenantId, filters),
    db.from("tenants").select("slug, subdomain").eq("id", tenantId).maybeSingle(),
    countApplicantListProfiles(db, tenantId),
  ]);
  if (tenantResult.error) throw tenantResult.error;
  const tenantSlug = String(tenantResult.data?.slug ?? tenantResult.data?.subdomain ?? "").trim().toLowerCase();
  return { jobs, tenantId, tenantSlug: tenantSlug || null, totalCandidateCount };
}
