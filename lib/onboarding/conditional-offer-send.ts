import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeWorkerPayRateAmount } from "@/lib/admin/worker-pay-rate";
import {
  matchTenantStepForAssignedRecord,
  toAssignedStepRecordInput,
  ASSIGNED_STEP_RECORD_COLUMNS,
} from "@/lib/onboarding/assigned-workflow-steps";
import { sendCandidateStepEmail } from "@/lib/onboarding/candidate-step-email";
import {
  conditionalOfferCompensation,
  conditionalOfferDetails,
  conditionalOfferPreviousStep,
  isConditionalOfferStep,
  readConditionalOfferSentAt,
  readConditionalOfferSnapshot,
  type ConditionalOfferInspection,
  type ConditionalOfferSnapshot,
} from "@/lib/onboarding/conditional-offer";
import { ensureWorkerOnboardingProgress } from "@/lib/onboarding/ensure-worker-progress";
import { loadOfferDetailsForApplication } from "@/lib/onboarding/offer-acceptance";
import { loadScopedStepProgress } from "@/lib/onboarding/scoped-step-progress";
import { loadStaffStepContext } from "@/lib/onboarding/staff-workflow-step-review";
import type { StaffStepEmailResult } from "@/lib/onboarding/staff-step-review-shared";
import type { TenantOnboardingStep } from "@/lib/onboarding/types";

type StepFailure = { ok: false; status: number; code?: string; error: string };

async function loadInstanceRecords(
  supabase: SupabaseClient,
  params: { tenantId: string; instanceId: string }
) {
  const { data, error } = await supabase
    .from("applicant_workflow_step_records")
    .select(ASSIGNED_STEP_RECORD_COLUMNS)
    .eq("tenant_id", params.tenantId)
    .eq("workflow_instance_id", params.instanceId)
    .order("position", { ascending: true });
  if (error) throw error;
  return (data ?? []) as Array<Record<string, unknown>>;
}

function progressStatusByRecordId(
  records: Array<Record<string, unknown>>,
  tenantSteps: TenantOnboardingStep[],
  progressByStepId: Map<string, { status?: string | null }>
): Map<string, string | null> {
  const used = new Set<string>();
  const statuses = new Map<string, string | null>();
  for (const record of records) {
    const matched = matchTenantStepForAssignedRecord(
      toAssignedStepRecordInput(record),
      tenantSteps,
      used,
      (id) => progressByStepId.has(id)
    );
    if (!matched) continue;
    used.add(matched.id);
    const id = String(record.id ?? "");
    if (id) statuses.set(id, progressByStepId.get(matched.id)?.status ?? null);
  }
  return statuses;
}

export async function loadConditionalOfferInspection(
  supabase: SupabaseClient,
  params: {
    tenantId: string;
    workerId: string;
    applicationId: string | null;
    instanceId: string;
    tenantSteps: TenantOnboardingStep[];
    progressData: Record<string, unknown>;
  }
): Promise<ConditionalOfferInspection> {
  const [records, progressByStepId, live] = await Promise.all([
    loadInstanceRecords(supabase, { tenantId: params.tenantId, instanceId: params.instanceId }),
    loadScopedStepProgress(supabase, {
      tenantId: params.tenantId,
      workerId: params.workerId,
      applicationId: params.applicationId,
    }),
    params.applicationId
      ? loadOfferDetailsForApplication(supabase, {
          tenantId: params.tenantId,
          applicationId: params.applicationId,
          workerId: params.workerId,
        }).catch(() => null)
      : Promise.resolve(null),
  ]);
  const sentAt = readConditionalOfferSentAt(params.progressData);
  const snapshot = readConditionalOfferSnapshot(params.progressData);
  const details = sentAt && snapshot ? snapshot : conditionalOfferDetails(live);
  const previousStep = conditionalOfferPreviousStep(
    records.map((record) => ({
      id: String(record.id ?? ""),
      position: typeof record.position === "number" ? record.position : null,
      title: typeof record.title === "string" ? record.title : null,
      step_type: typeof record.step_type === "string" ? record.step_type : null,
      snapshot_step_id: typeof record.snapshot_step_id === "string" ? record.snapshot_step_id : null,
      is_required: record.is_required !== false,
      status: typeof record.status === "string" ? record.status : null,
      phase: typeof record.phase === "string" ? record.phase : null,
    })),
    progressStatusByRecordId(records, params.tenantSteps, progressByStepId)
  );
  return {
    details,
    sentAt,
    previousStep,
    needsPayRate: false,
  };
}

export async function candidateHasConditionalOfferSent(
  supabase: SupabaseClient,
  params: { tenantId: string; workerId: string; applicationId: string | null; stepId: string }
): Promise<boolean> {
  const progressByStepId = await loadScopedStepProgress(supabase, {
    tenantId: params.tenantId,
    workerId: params.workerId,
    applicationId: params.applicationId,
  });
  if (readConditionalOfferSentAt(progressByStepId.get(params.stepId)?.data ?? null)) return true;
  for (const row of progressByStepId.values()) {
    if (readConditionalOfferSentAt(row.data ?? null)) return true;
  }
  return false;
}

async function saveConditionalOfferSnapshot(
  supabase: SupabaseClient,
  params: {
    workerId: string;
    tenantId: string;
    applicationId: string | null;
    stepId: string;
    snapshot: ConditionalOfferSnapshot;
    actorUserId: string | null;
  }
): Promise<void> {
  const progress = await ensureWorkerOnboardingProgress(
    supabase,
    params.workerId,
    params.tenantId,
    params.applicationId
  );
  const existing = progress.steps.find((row) => row.onboarding_step_id === params.stepId);
  const data = {
    ...(existing?.data ?? {}),
    conditional_offer: params.snapshot,
    conditional_offer_sent_at: readConditionalOfferSentAt(existing?.data) ?? new Date().toISOString(),
    conditional_offer_sent_by: params.actorUserId,
  };
  const status = existing?.status === "completed" || existing?.status === "skipped" ? existing.status : "in_progress";
  if (existing) {
    const { error } = await supabase
      .from("worker_onboarding_step_progress")
      .update({ status, data, updated_at: new Date().toISOString() })
      .eq("worker_onboarding_progress_id", progress.progressId)
      .eq("onboarding_step_id", params.stepId);
    if (error) throw error;
    return;
  }
  const { error } = await supabase.from("worker_onboarding_step_progress").insert({
    worker_onboarding_progress_id: progress.progressId,
    worker_id: params.workerId,
    tenant_id: params.tenantId,
    onboarding_step_id: params.stepId,
    status: "in_progress",
    data,
    ...(params.applicationId ? { application_id: params.applicationId } : {}),
  });
  if (error) throw error;
}

export async function sendConditionalOffer(
  supabase: SupabaseClient,
  params: {
    workerId: string;
    tenantId: string;
    stepRecordId: string;
    agreedPayRate?: string | null;
    origin: string | null;
    actor: { userId: string | null; email: string | null };
    request?: Request;
  }
): Promise<{ ok: true; email: StaffStepEmailResult } | StepFailure> {
  const ctx = await loadStaffStepContext(supabase, {
    workerId: params.workerId,
    tenantId: params.tenantId,
    stepRecordId: params.stepRecordId,
  });
  if (!ctx.ok) return ctx;
  if (
    !isConditionalOfferStep({
      stepType: ctx.mapped.stepType,
      stepKey: ctx.mapped.stepKey,
      snapshotStepId: ctx.mapped.snapshotStepId,
      title: ctx.mapped.title,
      metadata: ctx.tenantStep?.metadata ?? null,
    })
  ) {
    return { ok: false, status: 409, code: "NOT_CONDITIONAL_OFFER", error: "This step is not the conditional offer." };
  }
  if (!ctx.mapped.tenantStepId || !ctx.applicationId) {
    return { ok: false, status: 409, code: "NO_APPLICATION", error: "This candidate is not linked to a job application." };
  }

  const progressByStepId = await loadScopedStepProgress(supabase, {
    tenantId: params.tenantId,
    workerId: params.workerId,
    applicationId: ctx.applicationId,
  });
  const existingData = progressByStepId.get(ctx.mapped.tenantStepId)?.data ?? {};
  const alreadySent = Boolean(readConditionalOfferSentAt(existingData));
  const inspection = await loadConditionalOfferInspection(supabase, {
    tenantId: params.tenantId,
    workerId: params.workerId,
    applicationId: ctx.applicationId,
    instanceId: String(ctx.instance.id),
    tenantSteps: ctx.config?.steps ?? [],
    progressData: existingData,
  });
  if (!alreadySent && !inspection.previousStep.ready) {
    const previous = inspection.previousStep.title ?? "the previous step";
    return {
      ok: false,
      status: 409,
      code: "PREVIOUS_STEP_OPEN",
      error: `Send the conditional offer after "${previous}" is optional or completed.`,
    };
  }

  let snapshot = alreadySent
    ? readConditionalOfferSnapshot(existingData) ?? inspection.details
    : inspection.details;
  if (!snapshot) {
    return { ok: false, status: 409, code: "NO_OFFER", error: "This application isn't linked to a job requisition." };
  }
  const enteredRate = String(params.agreedPayRate ?? "").trim();
  if (enteredRate) {
    const parsed = normalizeWorkerPayRateAmount(enteredRate);
    if (!parsed.ok) {
      return { ok: false, status: 400, code: "PAY_RATE_INVALID", error: parsed.error };
    }
    snapshot = { ...snapshot, compensation: conditionalOfferCompensation(parsed.value) };
  } else {
    snapshot = { ...snapshot, compensation: null };
  }

  await saveConditionalOfferSnapshot(supabase, {
    workerId: params.workerId,
    tenantId: params.tenantId,
    applicationId: ctx.applicationId,
    stepId: ctx.mapped.tenantStepId,
    snapshot: { ...snapshot, startDate: null },
    actorUserId: params.actor.userId,
  });

  return sendCandidateStepEmail(supabase, {
    workerId: params.workerId,
    tenantId: params.tenantId,
    stepRecordId: params.stepRecordId,
    origin: params.origin,
    actor: params.actor,
    request: params.request,
  });
}
