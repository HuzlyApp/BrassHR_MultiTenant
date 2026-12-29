import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isOfferAcceptanceStep } from "@/lib/onboarding/offer-acceptance";
import { workflowHasReleasedOffer, type OfferReleaseStepRecord } from "@/lib/onboarding/offer-release";

type ApplicationScope = { tenantId: string; workerId: string; applicationId: string };

/** Provider success is required; reminders and skipped deliveries never release an offer. */
export async function recordOfferDelivery(
  supabase: SupabaseClient,
  scope: ApplicationScope,
  sent: boolean
): Promise<void> {
  if (!sent) return;
  const { data, error } = await supabase.from("job_applications")
    .update({ offer_sent_at: new Date().toISOString() })
    .eq("tenant_id", scope.tenantId).eq("worker_id", scope.workerId).eq("id", scope.applicationId)
    .select("id").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("The offer email was sent, but its delivery could not be saved. Please retry Send Offer.");
}

export async function wasApplicationOfferSent(supabase: SupabaseClient, scope: ApplicationScope): Promise<boolean> {
  const { data, error } = await supabase.from("job_applications").select("offer_sent_at")
    .eq("tenant_id", scope.tenantId).eq("worker_id", scope.workerId).eq("id", scope.applicationId)
    .maybeSingle();
  if (error) throw error;
  return Boolean(data?.offer_sent_at);
}

async function markOfferReleased(supabase: SupabaseClient, scope: ApplicationScope): Promise<void> {
  const { data, error } = await supabase.from("job_applications")
    .update({ offer_sent_at: new Date().toISOString() })
    .eq("tenant_id", scope.tenantId).eq("worker_id", scope.workerId).eq("id", scope.applicationId)
    .is("offer_sent_at", null)
    .select("id").maybeSingle();
  if (error) throw error;
  if (data) return;
  if (await wasApplicationOfferSent(supabase, scope)) return;
  throw new Error("The offer could not be released for candidate acceptance.");
}

async function loadOfferReleaseRecords(
  supabase: SupabaseClient,
  scope: ApplicationScope
): Promise<{ records: OfferReleaseStepRecord[]; offerStepStatus: string | null }> {
  const { data: instance, error: instanceError } = await supabase
    .from("applicant_workflow_instances")
    .select("id")
    .eq("tenant_id", scope.tenantId)
    .eq("worker_id", scope.workerId)
    .eq("application_id", scope.applicationId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (instanceError) throw instanceError;
  if (!instance?.id) return { records: [], offerStepStatus: null };

  const { data: records, error: recordsError } = await supabase
    .from("applicant_workflow_step_records")
    .select("position, title, step_type, snapshot_step_id, is_required, status, phase")
    .eq("tenant_id", scope.tenantId)
    .eq("workflow_instance_id", instance.id)
    .order("position", { ascending: true });
  if (recordsError) throw recordsError;

  const { data: progress, error: progressError } = await supabase
    .from("worker_onboarding_progress")
    .select("id")
    .eq("tenant_id", scope.tenantId)
    .eq("worker_id", scope.workerId)
    .eq("application_id", scope.applicationId)
    .maybeSingle();
  if (progressError) throw progressError;

  let offerStepStatus: string | null = null;
  if (progress?.id) {
    const { data: steps, error: stepsError } = await supabase
      .from("tenant_onboarding_steps")
      .select("id, step_key, step_type, title, metadata")
      .eq("tenant_id", scope.tenantId);
    if (stepsError) throw stepsError;
    const offerStepIds = (steps ?? [])
      .filter((step) =>
        isOfferAcceptanceStep({
          stepKey: step.step_key,
          stepType: step.step_type,
          title: step.title,
          metadata: (step.metadata as Record<string, unknown> | null) ?? null,
        })
      )
      .map((step) => step.id);
    if (offerStepIds.length) {
      const { data: offerProgress, error: offerProgressError } = await supabase
        .from("worker_onboarding_step_progress")
        .select("status")
        .eq("worker_onboarding_progress_id", progress.id)
        .in("onboarding_step_id", offerStepIds)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (offerProgressError) throw offerProgressError;
      offerStepStatus = typeof offerProgress?.status === "string" ? offerProgress.status : null;
    }
  }

  return { records: (records ?? []) as OfferReleaseStepRecord[], offerStepStatus };
}

/**
 * Accept Offer is allowed after Send Offer, or after the hiring workflow has
 * already unlocked Pay Rate Accepted. The second path covers every tenant whose
 * recruiter completed the offer steps without a separate Send Offer click.
 */
export async function ensureOfferReleasedForAcceptance(
  supabase: SupabaseClient,
  scope: ApplicationScope
): Promise<boolean> {
  if (await wasApplicationOfferSent(supabase, scope)) return true;
  const { records, offerStepStatus } = await loadOfferReleaseRecords(supabase, scope);
  if (!workflowHasReleasedOffer(records, offerStepStatus)) return false;
  await markOfferReleased(supabase, scope);
  return true;
}
