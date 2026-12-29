import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

export const facilityAccessSchema = z.object({
  clientId: z.string().uuid(),
  facilities: z.array(z.object({ facilityId: z.string().uuid(), canManageAssignments: z.boolean().default(false), canApproveTimesheets: z.boolean().optional() })).max(500),
}).refine(value => new Set(value.facilities.map(f => f.facilityId)).size === value.facilities.length, "Duplicate facilities");

export async function validateFacilityAccess(sb: SupabaseClient, tenantId: string, value: unknown) {
  const parsed = facilityAccessSchema.safeParse(value);
  if (!parsed.success) throw new Error("Choose a client and valid facility access.");
  const { data: client, error } = await sb.from("clients").select("id").eq("tenant_id", tenantId).eq("id", parsed.data.clientId).is("archived_at", null).maybeSingle();
  if (error || !client) throw new Error("Client not found in this tenant.");
  if (parsed.data.facilities.length) {
    const { data, error } = await sb.from("facility").select("id").eq("tenant_id", tenantId).eq("client_id", parsed.data.clientId)
      .is("archived_at", null).in("id", parsed.data.facilities.map(f => f.facilityId));
    if (error || data?.length !== parsed.data.facilities.length) throw new Error("Choose facilities belonging to the selected client.");
  }
  return parsed.data;
}
