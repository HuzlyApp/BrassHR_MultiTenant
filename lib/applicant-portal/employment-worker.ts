import type { SupabaseClient } from "@supabase/supabase-js";

export async function resolveEmploymentWorkerId(
  supabase: SupabaseClient,
  tenantId: string,
  candidateId: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from("workers")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("candidate_id", candidateId)
    .maybeSingle();
  if (error) throw error;
  return (data as { id?: string } | null)?.id ?? null;
}
