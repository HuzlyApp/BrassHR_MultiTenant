import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

export type ExistingPublicApplication = {
  applicationId: string;
  submittedAt: string | null;
};

/** Active application for this job and applicant auth user (public apply revisit). */
export async function findExistingPublicJobApplication(
  supabase: SupabaseClient,
  params: {
    tenantId: string;
    jobRequisitionId: string;
    authUserId: string;
  }
): Promise<ExistingPublicApplication | null> {
  const authUserId = params.authUserId.trim();
  if (!authUserId) return null;

  // Applications can already be bound to an authenticated applicant before a
  // legacy applicant_profiles row exists. Do not offer a fresh form in that case.
  const { data: direct, error: directError } = await supabase
    .from("job_applications")
    .select("id, submitted_at")
    .eq("tenant_id", params.tenantId)
    .eq("job_requisition_id", params.jobRequisitionId)
    .eq("applicant_auth_user_id", authUserId)
    .not("status", "in", '("rejected","withdrawn")')
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (directError) throw directError;
  if (direct?.id) return {applicationId: String(direct.id), submittedAt: typeof direct.submitted_at === "string" ? direct.submitted_at : null};

  const { data: profile, error: profileError } = await supabase
    .from("applicant_profiles")
    .select("id")
    .eq("tenant_id", params.tenantId)
    .eq("auth_user_id", authUserId)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!profile?.id) return null;

  const { data: application, error: applicationError } = await supabase
    .from("job_applications")
    .select("id, submitted_at")
    .eq("tenant_id", params.tenantId)
    .eq("job_requisition_id", params.jobRequisitionId)
    .eq("applicant_profile_id", profile.id)
    .not("status", "in", '("rejected","withdrawn")')
    .maybeSingle();
  if (applicationError) throw applicationError;
  if (!application?.id) return null;

  return {
    applicationId: String(application.id),
    submittedAt:
      typeof application.submitted_at === "string" ? application.submitted_at : null,
  };
}
