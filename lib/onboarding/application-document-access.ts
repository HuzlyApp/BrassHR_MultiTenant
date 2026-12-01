import type { SupabaseClient } from "@supabase/supabase-js";
import { isArchivedApplicationStatus } from "@/lib/jobs/application-status";
import { isTerminalApplicationStatus } from "@/lib/onboarding/workflow-phase";

/** True when uploads/downloads for this job application should be frozen (archived / position closed). */
export async function isApplicationDocumentAccessLocked(
  supabase: SupabaseClient,
  input: { tenantId: string; applicationId: string | null | undefined; workerId?: string }
): Promise<boolean> {
  const applicationId = input.applicationId?.trim();
  if (!applicationId) return false;

  let query = supabase
    .from("job_applications")
    .select("status, job_requisitions(status, closed_at, archived_at)")
    .eq("id", applicationId)
    .eq("tenant_id", input.tenantId);
  if (input.workerId) query = query.eq("worker_id", input.workerId);
  const { data, error } = await query.maybeSingle();

  if (error) throw error;
  if (!data) return true;
  const status = String(data.status ?? "").trim().toLowerCase();
  const jobRaw = data.job_requisitions;
  const job = Array.isArray(jobRaw) ? jobRaw[0] : jobRaw;
  const jobStatus = String(job?.status ?? "").trim().toLowerCase();
  return status === "closed" || isArchivedApplicationStatus(status) || isTerminalApplicationStatus(status) ||
    jobStatus === "closed" || jobStatus === "archived" || Boolean(job?.closed_at || job?.archived_at);
}

export function redactInspectableDocumentUrls<
  T extends { previewUrl?: string | null; downloadUrl?: string | null; fileUnavailable?: boolean },
>(doc: T): T {
  return {
    ...doc,
    previewUrl: null,
    downloadUrl: null,
    fileUnavailable: true,
  };
}
