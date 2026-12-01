import type { SupabaseClient } from "@supabase/supabase-js";

export const APPLICATION_FROZEN_MESSAGE = "This application is frozen because you accepted another offer.";

export async function isApplicationFrozen(sb: SupabaseClient, tenantId: string, applicationId: string): Promise<boolean> {
  const { data, error } = await sb.from("job_applications").select("frozen_by_application_id")
    .eq("tenant_id", tenantId).eq("id", applicationId).maybeSingle();
  if (error) throw error;
  return Boolean(data?.frozen_by_application_id);
}
