import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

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
