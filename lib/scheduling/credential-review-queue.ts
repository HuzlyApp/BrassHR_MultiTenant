import type { SupabaseClient } from "@supabase/supabase-js";
import type { ScheduleLocationScope } from "./schedule-manager-scope";
import {
  notifyWorkersMultiChannel,
  WORKER_DOCUMENTS_PORTAL_LINK,
} from "./schedule-notifications";
import { SchedulingError } from "./v1-contract";

export type PendingCredentialReviewItem = {
  id: string;
  workerId: string;
  employmentWorkerId: string | null;
  workerName: string;
  jobRole: string;
  credentialName: string;
  originalFileName: string | null;
  expiryDate: string | null;
  issuedDate: string | null;
  issuingOrganization: string | null;
  documentUrl: string | null;
  status: "uploaded" | "under_review";
  submittedAt: string;
  reviewNotes: string | null;
};

function isMissingCredentialsTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = String((error as { code?: string }).code ?? "");
  const msg = String((error as { message?: string }).message ?? "");
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    (/worker_credentials/i.test(msg) && /does not exist|schema cache/i.test(msg))
  );
}

export async function listPendingSchedulingCredentialReviews(
  supabase: SupabaseClient,
  tenantId: string,
  managerScope?: ScheduleLocationScope,
): Promise<PendingCredentialReviewItem[]> {
  const { data: credRows, error: credError } = await supabase
    .from("worker_credentials")
    .select(
      "id, worker_id, license_name, issuing_organization, issued_date, expiry_date, document_url, original_file_name, status, review_notes, created_at, updated_at",
    )
    .eq("tenant_id", tenantId)
    .in("status", ["uploaded", "under_review"])
    .order("updated_at", { ascending: true })
    .limit(100);

  if (credError) {
    if (isMissingCredentialsTableError(credError)) return [];
    throw credError;
  }

  const rows = (credRows ?? []) as Array<{
    id: string;
    worker_id: string;
    license_name: string;
    issuing_organization: string | null;
    issued_date: string | null;
    expiry_date: string | null;
    document_url: string | null;
    original_file_name: string | null;
    status: string;
    review_notes: string | null;
    created_at: string;
    updated_at: string;
  }>;

  if (rows.length === 0) return [];

  const candidateIds = Array.from(new Set(rows.map((r) => r.worker_id).filter(Boolean)));
  const [{ data: candidates }, { data: empWorkers }] = await Promise.all([
    supabase
      .from("worker")
      .select("id, first_name, last_name, job_role")
      .eq("tenant_id", tenantId)
      .in("id", candidateIds),
    supabase
      .from("workers")
      .select("id, candidate_id, first_name, last_name, job_role")
      .eq("tenant_id", tenantId)
      .in("candidate_id", candidateIds),
  ]);

  const candById = new Map(
    ((candidates ?? []) as Array<{ id: string; first_name?: string | null; last_name?: string | null; job_role?: string | null }>).map(
      (c) => [c.id, c],
    ),
  );
  const empByCandId = new Map(
    ((empWorkers ?? []) as Array<{ id: string; candidate_id?: string | null; first_name?: string | null; last_name?: string | null; job_role?: string | null }>)
      .filter((w) => w.candidate_id)
      .map((w) => [String(w.candidate_id), w]),
  );

  let allowedEmpIds: Set<string> | null = null;
  if (managerScope?.isScoped && managerScope.facilityIds.length > 0 && empByCandId.size > 0) {
    const empIds = Array.from(empByCandId.values()).map((w) => w.id);
    const { data: scopedShifts } = await supabase
      .from("employee_schedule_shifts")
      .select("worker_id")
      .eq("tenant_id", tenantId)
      .in("facility_id", managerScope.facilityIds)
      .in("worker_id", empIds);
    allowedEmpIds = new Set(
      ((scopedShifts ?? []) as Array<{ worker_id?: string | null }>)
        .map((r) => r.worker_id)
        .filter((v): v is string => Boolean(v)),
    );
  }

  const items: PendingCredentialReviewItem[] = [];
  for (const row of rows) {
    const cand = candById.get(row.worker_id);
    const emp = empByCandId.get(row.worker_id);
    if (allowedEmpIds && emp && !allowedEmpIds.has(emp.id)) {
      continue;
    }
    const workerName =
      `${cand?.first_name ?? emp?.first_name ?? ""} ${cand?.last_name ?? emp?.last_name ?? ""}`.trim() ||
      "Worker";
    const jobRole = cand?.job_role?.trim() || emp?.job_role?.trim() || "";
    items.push({
      id: row.id,
      workerId: row.worker_id,
      employmentWorkerId: emp?.id ?? null,
      workerName,
      jobRole,
      credentialName: row.license_name,
      originalFileName: row.original_file_name,
      expiryDate: row.expiry_date ? String(row.expiry_date).slice(0, 10) : null,
      issuedDate: row.issued_date ? String(row.issued_date).slice(0, 10) : null,
      issuingOrganization: row.issuing_organization,
      documentUrl: row.document_url,
      status: row.status === "uploaded" ? "uploaded" : "under_review",
      submittedAt: row.updated_at || row.created_at,
      reviewNotes: row.review_notes,
    });
  }

  return items;
}

export async function reviewSchedulingCredential(
  supabase: SupabaseClient,
  tenantId: string,
  actorUserId: string | null,
  input: {
    id: string;
    decision: "approved" | "needs_revision";
    reason?: string | null;
  },
): Promise<{ id: string; status: "approved" | "needs_revision"; reviewNotes: string | null; reviewedAt: string }> {
  const cleanReason = input.reason?.trim() ? input.reason.trim().slice(0, 500) : null;
  if (cleanReason && /<\/?[a-z][^>]*>/i.test(cleanReason)) {
    throw new SchedulingError("Reason must be plain text without HTML tags.", "VALIDATION_ERROR", 400);
  }
  if (input.decision === "needs_revision" && (!cleanReason || cleanReason.length < 3)) {
    throw new SchedulingError("Add a reason (at least 3 characters) that the worker will see.", "VALIDATION_ERROR", 400);
  }

  const { data: existing, error: fetchError } = await supabase
    .from("worker_credentials")
    .select("id, worker_id, license_name, status")
    .eq("tenant_id", tenantId)
    .eq("id", input.id)
    .maybeSingle();

  if (fetchError) throw fetchError;
  if (!existing) {
    throw new SchedulingError("Credential submission not found.", "NOT_FOUND", 404);
  }

  const nowIso = new Date().toISOString();
  const { error: updateError } = await supabase
    .from("worker_credentials")
    .update({
      status: input.decision,
      review_notes: cleanReason,
      reviewed_at: nowIso,
      reviewed_by: actorUserId,
      updated_by: actorUserId,
    })
    .eq("tenant_id", tenantId)
    .eq("id", input.id);

  if (updateError) throw updateError;

  const credName = String((existing as { license_name?: string }).license_name ?? "Credential");
  const candidateId = String((existing as { worker_id: string }).worker_id);

  const isApproved = input.decision === "approved";
  await notifyWorkersMultiChannel(supabase, {
    tenantId,
    candidateIds: [candidateId],
    type: "credential_review",
    title: isApproved ? `${credName} approved` : `${credName} needs attention`,
    body: isApproved
      ? `Your ${credName} credential was approved and you are cleared for matching shifts.`
      : `Your ${credName} credential was sent back: ${cleanReason}`,
    emailSubject: isApproved
      ? `BrassHR: ${credName} approved`
      : `BrassHR: Action needed for your ${credName}`,
    link: WORKER_DOCUMENTS_PORTAL_LINK,
  });

  return {
    id: input.id,
    status: input.decision,
    reviewNotes: cleanReason,
    reviewedAt: nowIso,
  };
}
