import type { SupabaseClient } from "@supabase/supabase-js";
import { createNotification } from "@/lib/notifications/create-notification";
import type { ApplicantLifecyclePhase } from "@/lib/onboarding/workflow-phase";
import { stepReadyTemplateKey } from "@/lib/onboarding/step-ready-email";

export function formatCandidateStepReadyNotification(params: {
  nextStepTitle: string;
  jobTitle?: string | null;
}): { title: string; body: string } | null {
  const nextStepTitle = params.nextStepTitle.trim();
  if (!nextStepTitle) return null;
  const jobTitle = params.jobTitle?.trim() || null;
  return {
    title: jobTitle
      ? `${nextStepTitle} is ready for ${jobTitle}`
      : `${nextStepTitle} is ready`,
    body: jobTitle
      ? `Complete "${nextStepTitle}" for ${jobTitle} to continue your application.`
      : `Complete "${nextStepTitle}" to continue your application.`,
  };
}

/**
 * In-app portal notification when a candidate-owned workflow step becomes ready.
 * Failures are logged only — never block email or staff complete.
 */
export async function notifyCandidateStepReadyInPortal(
  supabase: SupabaseClient,
  params: {
    tenantId: string;
    workerId: string;
    nextStepTitle: string;
    jobTitle?: string | null;
    /** Relative portal path to open the step (not a magic-link URL). */
    link?: string | null;
    phase?: ApplicantLifecyclePhase | string | null;
  }
): Promise<boolean> {
  const copy = formatCandidateStepReadyNotification({
    nextStepTitle: params.nextStepTitle,
    jobTitle: params.jobTitle,
  });
  if (!copy) return false;

  try {
    const { data: worker, error } = await supabase
      .from("worker")
      .select("user_id")
      .eq("id", params.workerId)
      .eq("tenant_id", params.tenantId)
      .maybeSingle();
    if (error) throw error;

    const userId = worker?.user_id != null ? String(worker.user_id).trim() : "";
    if (!userId) return false;

    const row = await createNotification(supabase, {
      tenantId: params.tenantId,
      userId,
      type: stepReadyTemplateKey(params.phase),
      title: copy.title,
      body: copy.body,
      link: params.link?.trim() || "/application/candidate",
    });
    return Boolean(row?.id);
  } catch (error) {
    console.error("[notify-candidate-step-ready] portal notification failed", {
      tenantId: params.tenantId,
      workerId: params.workerId,
      error: error instanceof Error ? error.message : error,
    });
    return false;
  }
}
