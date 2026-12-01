import type { SupabaseClient } from "@supabase/supabase-js";
import { isArchivedApplicationStatus } from "@/lib/jobs/application-status";
import { isTerminalApplicationStatus } from "@/lib/onboarding/workflow-phase";

/** True when uploads/downloads for this job application should be frozen (archived / position closed). */
export async function isApplicationDocumentAccessLocked(
  supabase: SupabaseClient,
  input: { tenantId: string; applicationId: string | null | undefined }
): Promise<boolean> {
  const applicationId = input.applicationId?.trim();
  if (!applicationId) return false;

  const { data, error } = await supabase
    .from("job_applications")
    .select("status")
    .eq("id", applicationId)
    .eq("tenant_id", input.tenantId)
    .maybeSingle();

  if (error) throw error;
  const status = data?.status;
  return isArchivedApplicationStatus(status) || isTerminalApplicationStatus(status);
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