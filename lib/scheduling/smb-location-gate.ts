import type { SupabaseClient } from "@supabase/supabase-js";
import { isSmbTenant } from "@/lib/tenant/smb-gating";

export class SmbLocationScheduleGateError extends Error {
  readonly status = 409;
  readonly code = "SMB_UNAPPROVED_EMPLOYEE_SCHEDULE";
}

/**
 * SMB Edition FSD P10: an unapproved candidate cannot be scheduled at a location.
 * Accepts either employment `workers.id` or candidate `worker.id` (`candidate_id`).
 * Staffing tenants are unaffected.
 */
export async function assertSmbApprovedForLocationSchedule(
  supabase: SupabaseClient,
  tenantId: string,
  ids: Array<string | null | undefined>,
  options?: { knownSmb?: boolean }
): Promise<void> {
  const cleanIds = Array.from(
    new Set(ids.map((id) => (typeof id === "string" ? id.trim() : "")).filter(Boolean))
  );
  if (cleanIds.length === 0) return;

  const smb =
    options?.knownSmb !== undefined
      ? options.knownSmb
      : await isSmbTenant(supabase, tenantId).catch(() => false);
  if (!smb) return;

  const [{ data: byWorkerId, error: err1 }, { data: byCandidateId, error: err2 }] =
    await Promise.all([
      supabase
        .from("workers")
        .select("id, candidate_id")
        .eq("tenant_id", tenantId)
        .eq("conversion_status", "converted")
        .is("archived_at", null)
        .in("id", cleanIds),
      supabase
        .from("workers")
        .select("id, candidate_id")
        .eq("tenant_id", tenantId)
        .eq("conversion_status", "converted")
        .is("archived_at", null)
        .in("candidate_id", cleanIds),
    ]);

  if (err1) throw err1;
  if (err2) throw err2;

  const approvedIds = new Set<string>();
  for (const row of (byWorkerId ?? []) as Array<{ id?: string | null; candidate_id?: string | null }>) {
    if (row.id) approvedIds.add(String(row.id));
    if (row.candidate_id) approvedIds.add(String(row.candidate_id));
  }
  for (const row of (byCandidateId ?? []) as Array<{ id?: string | null; candidate_id?: string | null }>) {
    if (row.id) approvedIds.add(String(row.id));
    if (row.candidate_id) approvedIds.add(String(row.candidate_id));
  }

  const unapproved = cleanIds.find((id) => !approvedIds.has(id));
  if (unapproved) {
    throw new SmbLocationScheduleGateError(
      "This person must be approved as an employee before they can be scheduled at a location."
    );
  }
}
