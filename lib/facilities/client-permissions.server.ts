import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Use only after the actor-validated workspace/RPC has established tenant membership. */
export async function loadClientAdminCapabilities(
  sb: SupabaseClient,
  tenantId: string,
): Promise<Set<string>> {
  const result = await sb
    .from("tenant_role_permissions")
    .select("resource_key")
    .eq("tenant_id", tenantId)
    .eq("role_key", "client_admin")
    .eq("can_view", true);
  if (result.error) throw result.error;
  return new Set((result.data ?? []).map((row) => row.resource_key as string));
}
