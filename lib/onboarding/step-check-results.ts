import type { SupabaseClient } from "@supabase/supabase-js";
import type { StepPillTone } from "@/lib/onboarding/interview-step";

export type StepCheckKind = "compliance" | "facility";

/** Result stored in `compliance_checks` / `facility_approvals` for one candidate workflow step. */
export type StepCheckResult = {
  kind: StepCheckKind;
  typeLabel: string;
  status: string;
  statusLabel: string;
  tone: StepPillTone;
  facilityName: string | null;
  vendorName: string | null;
  externalRef: string | null;
  resultSummary: string | null;
  notes: string | null;
  completedAt: string | null;
  completedByName: string | null;
  updatedAt: string | null;
};

const CHECK_TYPE_LABELS: Record<string, string> = {
  background: "Background check",
  drug: "Drug test / screening",
  oig: "OIG / exclusion check",
  other: "Compliance check",
};

const COMPLIANCE_STATUS: Record<string, { label: string; tone: StepPillTone }> = {
  not_started: { label: "Not Started", tone: "neutral" },
  pending: { label: "Pending", tone: "warning" },
  in_progress: { label: "In Progress", tone: "info" },
  passed: { label: "Passed", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  not_required: { label: "Not Required", tone: "neutral" },
  waived: { label: "Waived", tone: "neutral" },
};

const FACILITY_STATUS: Record<string, { label: string; tone: StepPillTone }> = {
  pending: { label: "Pending", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
  not_required: { label: "Not Required", tone: "neutral" },
};

const COMPLIANCE_STEP_TYPES: Record<string, string> = {
  "background-check": "background",
  "drug-test-screening": "drug",
  "oig-exclusion-check": "oig",
};

function normalizeLibraryId(value: string | null | undefined): string {
  return String(value ?? "").trim().toLowerCase().replaceAll("_", "-");
}

function asText(value: unknown): string | null {
  const text = String(value ?? "").trim();
  return text || null;
}

export function stepCheckKind(stepType: string | null | undefined): StepCheckKind | null {
  const key = normalizeLibraryId(stepType);
  if (COMPLIANCE_STEP_TYPES[key]) return "compliance";
  if (key === "manager-facility-approval") return "facility";
  return null;
}

export function toStepCheckResult(kind: StepCheckKind, row: Record<string, unknown>): StepCheckResult {
  const status = asText(row.status) ?? (kind === "facility" ? "pending" : "not_started");
  const statusMeta =
    (kind === "facility" ? FACILITY_STATUS : COMPLIANCE_STATUS)[status] ?? { label: status, tone: "neutral" as const };
  return {
    kind,
    typeLabel:
      kind === "facility"
        ? "Facility approval"
        : CHECK_TYPE_LABELS[asText(row.check_type) ?? "other"] ?? CHECK_TYPE_LABELS.other,
    status,
    statusLabel: statusMeta.label,
    tone: statusMeta.tone,
    facilityName: asText(row.facility_name),
    vendorName: asText(row.vendor_name),
    externalRef: asText(row.external_ref),
    resultSummary: asText(row.result_summary),
    notes: asText(row.notes),
    completedAt: asText(row.completed_at),
    completedByName: asText(row.completed_by_name),
    updatedAt: asText(row.updated_at),
  };
}

export function complianceCheckTypeForStep(stepType: string | null | undefined): string | null {
  return COMPLIANCE_STEP_TYPES[normalizeLibraryId(stepType)] ?? null;
}

export const COMPLIANCE_RESULT_STATUSES = ["passed", "failed", "waived", "not_required"] as const;
export type ComplianceResultStatus = (typeof COMPLIANCE_RESULT_STATUSES)[number];

export type ComplianceEvidenceInput = {
  status: ComplianceResultStatus;
  vendorName: string;
  externalRef?: string | null;
  resultSummary?: string | null;
  notes?: string | null;
};

export function hasRequiredComplianceEvidence(
  check: Pick<StepCheckResult, "status" | "vendorName" | "resultSummary" | "notes"> | null | undefined
): boolean {
  if (!check) return false;
  const status = String(check.status ?? "").trim().toLowerCase();
  const hasResult = (COMPLIANCE_RESULT_STATUSES as readonly string[]).includes(status);
  const hasVendorOrNotes = Boolean(
    check.vendorName?.trim() || check.resultSummary?.trim() || check.notes?.trim()
  );
  return hasResult && hasVendorOrNotes;
}

export async function loadStepCheckResult(
  supabase: SupabaseClient,
  params: { tenantId: string; stepRecordId: string; stepType: string | null | undefined }
): Promise<StepCheckResult | null> {
  const kind = stepCheckKind(params.stepType);
  if (!kind) return null;
  const { data, error } =
    kind === "facility"
      ? await supabase
          .from("facility_approvals")
          .select("status, facility_name, notes, completed_at, completed_by_name, updated_at")
          .eq("tenant_id", params.tenantId)
          .eq("step_record_id", params.stepRecordId)
          .maybeSingle()
      : await supabase
          .from("compliance_checks")
          .select(
            "check_type, status, vendor_name, external_ref, result_summary, notes, completed_at, completed_by_name, updated_at"
          )
          .eq("tenant_id", params.tenantId)
          .eq("step_record_id", params.stepRecordId)
          .maybeSingle();
  if (error) {
    if (/does not exist|schema cache/i.test(error.message)) return null;
    throw error;
  }
  return data ? toStepCheckResult(kind, data as Record<string, unknown>) : null;
}

/** Persist vendor + result for a compliance step before Mark as complete. */
export async function upsertComplianceCheckEvidence(
  supabase: SupabaseClient,
  params: {
    tenantId: string;
    workerId: string;
    stepRecordId: string;
    workflowInstanceId: string;
    stepType: string | null | undefined;
    applicationId?: string | null;
    jobRequisitionId?: string | null;
    evidence: ComplianceEvidenceInput;
    actor: { userId: string | null; email: string | null; displayName?: string | null };
  }
): Promise<{ ok: true; result: StepCheckResult } | { ok: false; error: string }> {
  const checkType = complianceCheckTypeForStep(params.stepType) ?? "other";
  const vendorName = params.evidence.vendorName.trim();
  if (!vendorName) return { ok: false, error: "Enter the vendor that ran this compliance check." };
  if (!(COMPLIANCE_RESULT_STATUSES as readonly string[]).includes(params.evidence.status)) {
    return { ok: false, error: "Choose a result: Passed, Failed, or Waived." };
  }

  const now = new Date().toISOString();
  const completedByName =
    params.actor.displayName?.trim() ||
    params.actor.email?.trim() ||
    null;
  const patch = {
    tenant_id: params.tenantId,
    worker_id: params.workerId,
    application_id: params.applicationId ?? null,
    job_requisition_id: params.jobRequisitionId ?? null,
    workflow_instance_id: params.workflowInstanceId,
    step_record_id: params.stepRecordId,
    check_type: checkType,
    status: params.evidence.status,
    vendor_name: vendorName,
    external_ref: params.evidence.externalRef?.trim() || null,
    result_summary: params.evidence.resultSummary?.trim() || null,
    notes: params.evidence.notes?.trim() || null,
    completed_at: now,
    completed_by: params.actor.userId,
    completed_by_name: completedByName,
    updated_at: now,
  };

  const { data, error } = await supabase
    .from("compliance_checks")
    .upsert(patch, { onConflict: "step_record_id" })
    .select(
      "check_type, status, vendor_name, external_ref, result_summary, notes, completed_at, completed_by_name, updated_at"
    )
    .single();

  if (error) {
    if (/does not exist|schema cache/i.test(error.message)) {
      return { ok: false, error: "Compliance checks are not available in this environment yet." };
    }
    return { ok: false, error: error.message || "Could not save the compliance result." };
  }

  return { ok: true, result: toStepCheckResult("compliance", data as Record<string, unknown>) };
}
