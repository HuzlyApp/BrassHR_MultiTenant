import type { SupabaseClient } from "@supabase/supabase-js";
import { FirmaError } from "@/lib/firma/errors";
import {
  createAndSendFirmaSigningRequest,
  getFirmaSigningRequest,
  getFirmaSigningRequestUsers,
  getFirmaTemplate,
  listFirmaTemplateFields,
  isFirmaConfigured,
  resolveApplicantSigningRecipient,
  resolveFirmaSigningIframeUrl,
} from "@/lib/firma/client";
import {
  FirmaWorkspaceConfigError,
  isStoredFirmaWorkspaceMismatch,
  resolveTenantFirmaWorkspaceId,
} from "@/lib/firma/resolve-tenant-workspace";
import {
  getFirmaSigningSessionStaleReason,
  isFirmaSigningSessionStale,
} from "@/lib/firma/session-staleness";
import {
  logFirmaWorkspaceBrandingSyncFailure,
  syncTenantBrandingToFirmaWorkspace,
} from "@/lib/firma/sync-workspace-branding";
import {
  getFirmaRecruiterTemplateId,
  isFirmaSigningComplete,
  mapFirmaStatusToOnboardingStatus,
  normalizeFirmaSigningStatus,
  resolveFirmaSigningStatusFromSources,
} from "@/lib/onboarding/firma-step-settings";
import { ensureRecruiterTemplateForApplicantSigning } from "@/lib/recruiter-templates/service";
import { RecruiterTemplateError } from "@/lib/recruiter-templates/errors";
import {
  DRAFT_PREVIEW_APPLICANT_EMAIL,
  getDraftPreviewFirmaSignerEmailFallback,
  isUndeliverableDraftPreviewEmail,
  resolveDraftPreviewFirmaSignerEmail,
} from "@/lib/onboarding/is-draft-preview";
import { isDeliverableApplicantEmail } from "@/lib/onboardingStep1Validation";
import { resolveApplicationContextForWorker } from "@/lib/jobs/resolve-application-context";
import {
  buildFirmaFieldPrefillOverrides,
  buildFirmaRecipientPrefillPayload,
  EMPTY_FIRMA_SIGNING_PREFILL,
  loadFirmaSigningTemplateFieldMappings,
  resolveFirmaSigningPrefillValues,
  type FirmaSigningAddressPrefill,
  type FirmaSigningPrefillValues,
} from "@/lib/onboarding/firma-signing-prefill";
import type { OnboardingStepStatus, TenantOnboardingStep } from "@/lib/onboarding/types";

export type WorkerFirmaSigningSessionRow = {
  id: string;
  tenant_id: string;
  worker_id: string;
  onboarding_step_id: string;
  application_id?: string | null;
  recruiter_template_id: string | null;
  firma_template_id: string | null;
  firma_workspace_id: string | null;
  signing_request_id: string;
  signing_request_user_id: string | null;
  firma_status: string;
  iframe_url: string | null;
  created_at: string;
  updated_at: string;
};

export type FirmaSigningSessionPayload = {
  signing_request_id: string;
  signing_request_user_id: string | null;
  iframe_url: string | null;
  firma_status: string;
  onboarding_status: OnboardingStepStatus;
  step_key: string;
  step_title: string;
  recruiter_template_id: string | null;
  firma_template_id: string | null;
};

export type EnsureFirmaSigningSessionInput = {
  supabase: SupabaseClient;
  tenantId: string;
  workerId: string;
  applicantEmail: string;
  applicantFirstName: string;
  applicantLastName?: string | null;
  /** Optional address seed (usually from worker / parsed resume). */
  applicantAddress?: Partial<FirmaSigningAddressPrefill> | null;
  /** Optional job title seed; otherwise resolved from the linked job requisition. */
  jobTitle?: string | null;
  step: TenantOnboardingStep;
  /** Optional explicit job application id (multi-app tenants). */
  applicationId?: string | null;
};

export type SyncFirmaSigningSessionStatusInput = EnsureFirmaSigningSessionInput & {
  /** When the client is polling a specific Firma request (e.g. after session refresh). */
  signingRequestId?: string | null;
};

export type EnsureFirmaDraftPreviewSigningSessionInput = {
  supabase: SupabaseClient;
  tenantId: string;
  step: TenantOnboardingStep;
  applicantEmail?: string;
  applicantFirstName?: string;
  applicantLastName?: string | null;
};

function isFirmaEmailBounceError(err: unknown): boolean {
  const message =
    err instanceof FirmaError
      ? err.message
      : err instanceof Error
        ? err.message
        : String(err);
  return /bounce|can't receive email|cannot receive email/i.test(message);
}

function isFirmaWorkspaceMismatchMessage(message: string): boolean {
  const normalized = message.trim().toLowerCase();
  return (
    normalized.includes("does not belong to this workspace") ||
    normalized.includes("invalid_template") ||
    normalized.includes("workspace mismatch")
  );
}

function readUnknownErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message.trim()) return err.message;
  if (err && typeof err === "object" && "message" in err) {
    const message = (err as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return "Unable to send this document for signature.";
}

function readUnknownErrorCode(err: unknown): string | null {
  if (err && typeof err === "object" && "code" in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === "string" && code.trim()) return code.trim();
  }
  return null;
}

function isMissingOnConflictTargetError(err: unknown): boolean {
  const code = readUnknownErrorCode(err);
  const message = readUnknownErrorMessage(err).toLowerCase();
  return (
    code === "42P10" ||
    message.includes("no unique or exclusion constraint matching the on conflict specification")
  );
}

function isMissingApplicationIdColumnError(err: unknown): boolean {
  const code = readUnknownErrorCode(err);
  const message = readUnknownErrorMessage(err).toLowerCase();
  return (
    code === "42703" ||
    (message.includes("application_id") && message.includes("does not exist"))
  );
}

export function mapFirmaSigningCreateError(err: unknown): FirmaOnboardingSigningError {
  if (err instanceof FirmaOnboardingSigningError) return err;
  if (err instanceof FirmaWorkspaceConfigError) {
    return new FirmaOnboardingSigningError(err.message, "WORKSPACE_NOT_CONFIGURED", err.status);
  }
  if (err instanceof FirmaError) {
    if (err.code === "NOT_FOUND" || isFirmaWorkspaceMismatchMessage(err.message)) {
      return new FirmaOnboardingSigningError(
        "The attached signature template is not available in this organization's e-signature workspace. Open Template Builder, re-open the template (or use force recreate), publish again, then retry onboarding.",
        "TEMPLATE_WORKSPACE_MISMATCH",
        409
      );
    }
    if (err.code === "AUTH_ERROR") {
      return new FirmaOnboardingSigningError(
        "E-signature service credentials do not have access to this organization's workspace. Verify the API key and workspace ID configuration.",
        "FIRMA_AUTH_MISMATCH",
        err.status
      );
    }
    if (isFirmaEmailBounceError(err)) {
      return new FirmaOnboardingSigningError(
        "The applicant email cannot receive signing requests. Complete the first onboarding step with a valid email address.",
        "INVALID_APPLICANT_EMAIL",
        400
      );
    }
    return new FirmaOnboardingSigningError(err.message, "CREATE_FAILED", err.status);
  }
  const message = readUnknownErrorMessage(err);
  if (isFirmaWorkspaceMismatchMessage(message)) {
    return new FirmaOnboardingSigningError(
      "The attached signature template is not available in this organization's e-signature workspace. Open Template Builder, re-open the template (or use force recreate), publish again, then retry onboarding.",
      "TEMPLATE_WORKSPACE_MISMATCH",
      409
    );
  }
  if (isFirmaEmailBounceError(err)) {
    return new FirmaOnboardingSigningError(
      "The applicant email cannot receive signing requests. Complete the first onboarding step with a valid email address.",
      "INVALID_APPLICANT_EMAIL",
      400
    );
  }
  return new FirmaOnboardingSigningError(message, "CREATE_FAILED", 500);
}

export class FirmaOnboardingSigningError extends Error {
  constructor(
    message: string,
    readonly code:
      | "MISSING_TEMPLATE"
      | "TEMPLATE_NOT_PUBLISHED"
      | "TEMPLATE_HAS_NO_FIELDS"
      | "TEMPLATE_WORKSPACE_MISMATCH"
      | "SESSION_WORKSPACE_MISMATCH"
      | "WORKSPACE_NOT_CONFIGURED"
      | "FIRMA_AUTH_MISMATCH"
      | "FIRMA_NOT_CONFIGURED"
      | "CREATE_FAILED"
      | "INVALID_SESSION"
      | "SIGNING_REQUEST_DRAFT"
      | "IFRAME_UNAVAILABLE"
      | "INVALID_APPLICANT_EMAIL",
    readonly status = 400
  ) {
    super(message);
    this.name = "FirmaOnboardingSigningError";
  }
}

export function assertValidApplicantEmailForSigning(email: string): void {
  const trimmed = email.trim();
  if (!trimmed) {
    throw new FirmaOnboardingSigningError(
      "Applicant email is required before creating a signing request. Complete the first onboarding step with a valid email.",
      "INVALID_APPLICANT_EMAIL",
      400
    );
  }
  if (!isDeliverableApplicantEmail(trimmed)) {
    throw new FirmaOnboardingSigningError(
      "A real applicant email is required before signing. Complete the first onboarding step with your email address.",
      "INVALID_APPLICANT_EMAIL",
      400
    );
  }
}

async function resolveWorkspaceForSigning(
  supabase: SupabaseClient,
  tenantId: string
): Promise<string> {
  try {
    return await resolveTenantFirmaWorkspaceId(supabase, tenantId);
  } catch (err) {
    if (err instanceof FirmaWorkspaceConfigError) {
      throw new FirmaOnboardingSigningError(err.message, "WORKSPACE_NOT_CONFIGURED", err.status);
    }
    throw err;
  }
}

async function loadRecruiterTemplate(
  supabase: SupabaseClient,
  tenantId: string,
  recruiterTemplateId: string
) {
  const { data, error } = await supabase
    .from("recruiter_templates")
    .select("id, tenant_id, name, status, firma_template_id, firma_workspace_id")
    .eq("id", recruiterTemplateId)
    .eq("tenant_id", tenantId)
    .maybeSingle();

  if (error) throw error;
  return data;
}

async function loadExistingSession(
  supabase: SupabaseClient,
  workerId: string,
  onboardingStepId: string,
  applicationId?: string | null
): Promise<WorkerFirmaSigningSessionRow | null> {
  let query = supabase.from("worker_firma_signing_sessions").select("*");

  if (applicationId) {
    query = query.eq("application_id", applicationId).eq("onboarding_step_id", onboardingStepId);
  } else {
    query = query.eq("worker_id", workerId).eq("onboarding_step_id", onboardingStepId);
  }

  const { data, error } = await query.maybeSingle();

  if (error) {
    // Production may not have application_id yet — fall back to worker-scoped lookup.
    if (applicationId && isMissingApplicationIdColumnError(error)) {
      return loadExistingSession(supabase, workerId, onboardingStepId, null);
    }
    throw error;
  }
  return (data as WorkerFirmaSigningSessionRow | null) ?? null;
}

async function clearSigningSession(supabase: SupabaseClient, sessionId: string): Promise<void> {
  const { error } = await supabase.from("worker_firma_signing_sessions").delete().eq("id", sessionId);
  if (error) throw error;
}

type UpsertSigningSessionRow = Omit<
  WorkerFirmaSigningSessionRow,
  "created_at" | "updated_at" | "id"
> & { id?: string; application_id?: string | null };

async function upsertSessionWithConflict(
  supabase: SupabaseClient,
  row: UpsertSigningSessionRow,
  onConflict: "application_id,onboarding_step_id" | "worker_id,onboarding_step_id"
): Promise<WorkerFirmaSigningSessionRow> {
  const now = new Date().toISOString();
  const payload: Record<string, unknown> = {
    ...row,
    updated_at: now,
  };

  if (onConflict === "worker_id,onboarding_step_id") {
    // Older schemas (and worker-scoped uniqueness) should not require application_id.
    delete payload.application_id;
  }

  const { data, error } = await supabase
    .from("worker_firma_signing_sessions")
    .upsert(payload, { onConflict })
    .select("*")
    .maybeSingle();

  if (error) throw error;
  if (!data) {
    throw new FirmaOnboardingSigningError("Failed to save signing session", "CREATE_FAILED", 500);
  }
  return data as WorkerFirmaSigningSessionRow;
}

/** Last-resort save when ON CONFLICT targets are missing (partial unique indexes / mid-migration). */
async function saveSessionWithoutConflict(
  supabase: SupabaseClient,
  row: UpsertSigningSessionRow
): Promise<WorkerFirmaSigningSessionRow> {
  const now = new Date().toISOString();
  const applicationId = row.application_id?.trim() || null;

  if (row.id) {
    const { data, error } = await supabase
      .from("worker_firma_signing_sessions")
      .update({ ...row, updated_at: now })
      .eq("id", row.id)
      .select("*")
      .maybeSingle();
    if (error) throw error;
    if (data) return data as WorkerFirmaSigningSessionRow;
  }

  const existing = await loadExistingSession(
    supabase,
    row.worker_id,
    row.onboarding_step_id,
    applicationId
  );
  if (existing?.id) {
    const { data, error } = await supabase
      .from("worker_firma_signing_sessions")
      .update({ ...row, id: existing.id, updated_at: now })
      .eq("id", existing.id)
      .select("*")
      .maybeSingle();
    if (error) throw error;
    if (data) return data as WorkerFirmaSigningSessionRow;
  }

  const insertPayload: Record<string, unknown> = {
    ...row,
    updated_at: now,
  };
  if (!applicationId) delete insertPayload.application_id;

  const { data, error } = await supabase
    .from("worker_firma_signing_sessions")
    .insert(insertPayload)
    .select("*")
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    throw new FirmaOnboardingSigningError("Failed to save signing session", "CREATE_FAILED", 500);
  }
  return data as WorkerFirmaSigningSessionRow;
}

async function upsertSession(
  supabase: SupabaseClient,
  row: UpsertSigningSessionRow
): Promise<WorkerFirmaSigningSessionRow> {
  const applicationId = row.application_id?.trim() || null;
  const preferApplicationScope = Boolean(applicationId);

  try {
    return await upsertSessionWithConflict(
      supabase,
      preferApplicationScope ? { ...row, application_id: applicationId } : row,
      preferApplicationScope
        ? "application_id,onboarding_step_id"
        : "worker_id,onboarding_step_id"
    );
  } catch (err) {
    if (
      preferApplicationScope &&
      (isMissingOnConflictTargetError(err) || isMissingApplicationIdColumnError(err))
    ) {
      try {
        return await upsertSessionWithConflict(supabase, row, "worker_id,onboarding_step_id");
      } catch (fallbackErr) {
        if (isMissingOnConflictTargetError(fallbackErr)) {
          return saveSessionWithoutConflict(supabase, {
            ...row,
            application_id: applicationId,
          });
        }
        throw fallbackErr;
      }
    }
    if (!preferApplicationScope && isMissingOnConflictTargetError(err)) {
      if (applicationId) {
        try {
          return await upsertSessionWithConflict(
            supabase,
            { ...row, application_id: applicationId },
            "application_id,onboarding_step_id"
          );
        } catch (appErr) {
          if (isMissingOnConflictTargetError(appErr) || isMissingApplicationIdColumnError(appErr)) {
            return saveSessionWithoutConflict(supabase, row);
          }
          throw appErr;
        }
      }
      return saveSessionWithoutConflict(supabase, row);
    }
    throw err;
  }
}

async function resolveSigningApplicationId(
  supabase: SupabaseClient,
  tenantId: string,
  workerId: string,
  applicationId?: string | null
): Promise<string | null> {
  try {
    const resolved = await resolveApplicationContextForWorker({
      supabase,
      tenantId,
      workerId,
      applicationId,
    });
    return resolved.applicationId;
  } catch (err) {
    // Non-fatal: signing can still proceed worker-scoped on older schemas.
    if (isMissingApplicationIdColumnError(err)) return null;
    console.warn("[firma-onboarding-signing] application resolve failed", {
      tenantId,
      workerId,
      message: readUnknownErrorMessage(err),
    });
    return null;
  }
}

function sessionPayloadFromFirma(
  step: TenantOnboardingStep,
  detail: {
    signing_request_id: string;
    signing_request_user_id: string | null;
    iframe_url: string | null;
    firma_status: string;
    recruiter_template_id: string | null;
    firma_template_id: string | null;
  }
): FirmaSigningSessionPayload {
  return {
    signing_request_id: detail.signing_request_id,
    signing_request_user_id: detail.signing_request_user_id,
    iframe_url: detail.iframe_url,
    firma_status: normalizeFirmaSigningStatus(detail.firma_status),
    onboarding_status: mapFirmaStatusToOnboardingStatus(detail.firma_status),
    step_key: step.step_key,
    step_title: step.title,
    recruiter_template_id: detail.recruiter_template_id,
    firma_template_id: detail.firma_template_id,
  };
}

async function resolveRecruiterTemplateForStep(
  supabase: SupabaseClient,
  tenantId: string,
  step: TenantOnboardingStep,
  workspaceId: string
) {
  const recruiterTemplateId = getFirmaRecruiterTemplateId(step);
  if (!recruiterTemplateId) {
    throw new FirmaOnboardingSigningError(
      "This onboarding step does not have a signature template attached",
      "MISSING_TEMPLATE",
      400
    );
  }

  if (!isFirmaConfigured()) {
    throw new FirmaOnboardingSigningError("The e-signature service is not configured", "FIRMA_NOT_CONFIGURED", 503);
  }

  let recruiterTemplate = await loadRecruiterTemplate(supabase, tenantId, recruiterTemplateId);
  if (!recruiterTemplate?.id) {
    throw new FirmaOnboardingSigningError("Signature template not found", "MISSING_TEMPLATE", 404);
  }
  if (recruiterTemplate.status !== "active" || !recruiterTemplate.firma_template_id) {
    throw new FirmaOnboardingSigningError(
      "Publish the signature template before applicants can sign",
      "TEMPLATE_NOT_PUBLISHED",
      400
    );
  }

  const workspaceMismatch = isStoredFirmaWorkspaceMismatch(
    recruiterTemplate.firma_workspace_id,
    workspaceId
  );
  let firmaTemplateAvailable = false;

  if (!workspaceMismatch) {
    try {
      await getFirmaTemplate(String(recruiterTemplate.firma_template_id), workspaceId);
      firmaTemplateAvailable = true;
    } catch (err) {
      if (
        !(
          err instanceof FirmaError &&
          (err.code === "NOT_FOUND" || isFirmaWorkspaceMismatchMessage(err.message))
        )
      ) {
        throw mapFirmaSigningCreateError(err);
      }
    }
  }

  if (workspaceMismatch || !firmaTemplateAvailable) {
    try {
      await ensureRecruiterTemplateForApplicantSigning(supabase, tenantId, recruiterTemplateId, {
        forceRecreate: workspaceMismatch || !firmaTemplateAvailable,
      });
      recruiterTemplate = await loadRecruiterTemplate(supabase, tenantId, recruiterTemplateId);
      if (!recruiterTemplate?.firma_template_id) {
        throw new FirmaOnboardingSigningError(
          "Publish the signature template before applicants can sign",
          "TEMPLATE_NOT_PUBLISHED",
          400
        );
      }
    } catch (err) {
      if (err instanceof RecruiterTemplateError) {
        throw new FirmaOnboardingSigningError(err.message, "TEMPLATE_WORKSPACE_MISMATCH", err.status);
      }
      throw mapFirmaSigningCreateError(err);
    }
  }

  return { recruiterTemplateId, recruiterTemplate };
}

function assertSigningRequestIsEmbeddable(firmaStatus: string): void {
  const status = normalizeFirmaSigningStatus(firmaStatus);
  if (status === "draft") {
    throw new FirmaOnboardingSigningError(
      "The signing request has not been sent yet. A new signing request will be created.",
      "SIGNING_REQUEST_DRAFT",
      409
    );
  }
}

async function syncSigningWorkspaceBranding(
  supabase: SupabaseClient,
  tenantId: string,
  workspaceId: string
): Promise<void> {
  try {
    await syncTenantBrandingToFirmaWorkspace(supabase, tenantId, workspaceId);
  } catch (err) {
    logFirmaWorkspaceBrandingSyncFailure(
      "applicant signing branding sync failed",
      { tenantId, workspaceId },
      err
    );
  }
}

async function createFirmaSigningSessionFromTemplate(
  input: {
    applicantEmail: string;
    applicantFirstName: string;
    applicantLastName?: string | null;
    prefill?: FirmaSigningPrefillValues | null;
    fieldMappings?: Array<{
      variable_name: string;
      app_data_source: string;
      firma_field_id?: string | null;
    }>;
  },
  firmaTemplateId: string,
  templateName: string,
  workspaceId: string
) {
  const fields = await listFirmaTemplateFields(firmaTemplateId, workspaceId);
  if (fields.length === 0) {
    throw new FirmaOnboardingSigningError(
      "This signature template has no signing fields. Ask your recruiter to configure and publish the correct document.",
      "TEMPLATE_HAS_NO_FIELDS",
      409
    );
  }
  const prefill: FirmaSigningPrefillValues = input.prefill ?? EMPTY_FIRMA_SIGNING_PREFILL;
  const recipientPrefill = buildFirmaRecipientPrefillPayload(prefill, {
    firstName: input.applicantFirstName,
    lastName: input.applicantLastName,
  });
  const fieldOverrides = buildFirmaFieldPrefillOverrides(input.fieldMappings ?? [], {
    firstName: input.applicantFirstName,
    lastName: input.applicantLastName,
    email: input.applicantEmail,
    prefill,
  });

  const detail = await createAndSendFirmaSigningRequest(
    {
      template_id: firmaTemplateId,
      name: `${templateName} — ${input.applicantFirstName}`.trim(),
      recipients: [
        {
          first_name: input.applicantFirstName,
          last_name: input.applicantLastName?.trim() || undefined,
          email: input.applicantEmail.trim().toLowerCase(),
          designation: "Signer",
          order: 1,
          ...recipientPrefill,
        },
      ],
      ...(fieldOverrides.length > 0 ? { fields: fieldOverrides } : {}),
    },
    workspaceId
  );

  const firmaStatus = normalizeFirmaSigningStatus(detail.status);
  assertSigningRequestIsEmbeddable(firmaStatus);

  const recipient = resolveApplicantSigningRecipient(detail, input.applicantEmail);
  const iframeUrl = resolveFirmaSigningIframeUrl(recipient);
  if (!iframeUrl) {
    throw new FirmaOnboardingSigningError(
      "The e-signature service did not return a signing URL for this applicant. The signing request may not have been sent successfully.",
      "IFRAME_UNAVAILABLE",
      502
    );
  }

  return {
    detail,
    recipient,
    iframeUrl,
    firmaStatus: resolveFirmaSigningStatusFromSources({
      requestStatus: detail.status,
      recipient,
    }),
  };
}

export async function ensureFirmaDraftPreviewSigningSession(
  input: EnsureFirmaDraftPreviewSigningSessionInput
): Promise<FirmaSigningSessionPayload> {
  const workspaceId = await resolveWorkspaceForSigning(input.supabase, input.tenantId);
  const { recruiterTemplateId, recruiterTemplate } = await resolveRecruiterTemplateForStep(
    input.supabase,
    input.tenantId,
    input.step,
    workspaceId
  );

  void syncSigningWorkspaceBranding(input.supabase, input.tenantId, workspaceId);

  const primaryEmail = input.applicantEmail?.trim() || DRAFT_PREVIEW_APPLICANT_EMAIL;
  const fallbackEmail = getDraftPreviewFirmaSignerEmailFallback();
  let signerEmail = resolveDraftPreviewFirmaSignerEmail(primaryEmail);
  const applicantFirstName = input.applicantFirstName?.trim() || "Draft Preview";

  try {
    await getFirmaTemplate(String(recruiterTemplate.firma_template_id), workspaceId);
  } catch (err) {
    throw mapFirmaSigningCreateError(err);
  }

  const createSession = async (applicantEmail: string) => {
    const created = await createFirmaSigningSessionFromTemplate(
      {
        applicantEmail,
        applicantFirstName,
        applicantLastName: input.applicantLastName,
      },
      String(recruiterTemplate.firma_template_id),
      recruiterTemplate.name ?? input.step.title,
      workspaceId
    );

    return sessionPayloadFromFirma(input.step, {
      signing_request_id: created.detail.id,
      signing_request_user_id: created.recipient?.id ?? null,
      iframe_url: created.iframeUrl,
      firma_status: created.firmaStatus,
      recruiter_template_id: recruiterTemplateId,
      firma_template_id: String(recruiterTemplate.firma_template_id),
    });
  };

  try {
    return await createSession(signerEmail);
  } catch (err) {
    if (
      signerEmail !== fallbackEmail &&
      !isUndeliverableDraftPreviewEmail(signerEmail) &&
      isFirmaEmailBounceError(err)
    ) {
      signerEmail = fallbackEmail;
      try {
        return await createSession(fallbackEmail);
      } catch (retryErr) {
        throw mapFirmaSigningCreateError(retryErr);
      }
    }
    throw mapFirmaSigningCreateError(err);
  }
}

function sessionPayload(
  step: TenantOnboardingStep,
  session: WorkerFirmaSigningSessionRow
): FirmaSigningSessionPayload {
  return {
    signing_request_id: session.signing_request_id,
    signing_request_user_id: session.signing_request_user_id,
    iframe_url: session.iframe_url,
    firma_status: normalizeFirmaSigningStatus(session.firma_status),
    onboarding_status: mapFirmaStatusToOnboardingStatus(session.firma_status),
    step_key: step.step_key,
    step_title: step.title,
    recruiter_template_id: session.recruiter_template_id,
    firma_template_id: session.firma_template_id,
  };
}

async function refreshSessionFromFirma(
  supabase: SupabaseClient,
  step: TenantOnboardingStep,
  session: WorkerFirmaSigningSessionRow,
  applicantEmail: string,
  workspaceId: string,
  expected: {
    recruiterTemplateId: string;
    firmaTemplateId: string;
  }
): Promise<WorkerFirmaSigningSessionRow> {
  const detail = await getFirmaSigningRequest(session.signing_request_id, workspaceId);
  const users =
    Array.isArray(detail.recipients) && detail.recipients.length > 0
      ? detail.recipients
      : await getFirmaSigningRequestUsers(session.signing_request_id, workspaceId);
  const recipient = resolveApplicantSigningRecipient(detail, applicantEmail, users);
  const iframeUrl = resolveFirmaSigningIframeUrl(recipient, session.signing_request_user_id);
  const firmaStatus = resolveFirmaSigningStatusFromSources({
    requestStatus: detail.status,
    recipient,
    fallback: session.firma_status,
  });

  const staleReason = getFirmaSigningSessionStaleReason({
    firmaStatus,
    storedWorkspaceId: session.firma_workspace_id,
    effectiveWorkspaceId: workspaceId,
    recruiterTemplateId: session.recruiter_template_id,
    expectedRecruiterTemplateId: expected.recruiterTemplateId,
    firmaTemplateId: session.firma_template_id,
    expectedFirmaTemplateId: expected.firmaTemplateId,
  });

  // Completed/signed sessions are "stale" for re-opening the iframe, but still valid for status sync.
  if (staleReason && !isFirmaSigningComplete(firmaStatus)) {
    throw new FirmaOnboardingSigningError(
      "The stored signing session is no longer valid",
      "INVALID_SESSION",
      410
    );
  }

  if (!iframeUrl && !isFirmaSigningComplete(firmaStatus)) {
    throw new FirmaOnboardingSigningError(
      "The e-signature service did not return a signing URL for this applicant",
      "IFRAME_UNAVAILABLE",
      502
    );
  }

  return upsertSession(supabase, {
    id: session.id,
    tenant_id: session.tenant_id,
    worker_id: session.worker_id,
    onboarding_step_id: session.onboarding_step_id,
    application_id: session.application_id ?? null,
    recruiter_template_id: session.recruiter_template_id,
    firma_template_id: session.firma_template_id,
    firma_workspace_id: workspaceId,
    signing_request_id: session.signing_request_id,
    signing_request_user_id: recipient?.id ?? session.signing_request_user_id,
    firma_status: firmaStatus,
    iframe_url: iframeUrl ?? session.iframe_url,
  });
}

/** Refresh signing status from Firma without discarding terminal/completed sessions. */
async function pullSigningSessionStatusFromFirma(
  supabase: SupabaseClient,
  _step: TenantOnboardingStep,
  session: WorkerFirmaSigningSessionRow,
  applicantEmail: string,
  workspaceId: string,
  signingRequestIdOverride?: string | null
): Promise<WorkerFirmaSigningSessionRow> {
  const signingRequestId = signingRequestIdOverride?.trim() || session.signing_request_id;
  const detail = await getFirmaSigningRequest(signingRequestId, workspaceId);
  const users =
    Array.isArray(detail.recipients) && detail.recipients.length > 0
      ? detail.recipients
      : await getFirmaSigningRequestUsers(signingRequestId, workspaceId);
  const recipient = resolveApplicantSigningRecipient(detail, applicantEmail, users);
  const iframeUrl = resolveFirmaSigningIframeUrl(recipient, session.signing_request_user_id);
  const firmaStatus = resolveFirmaSigningStatusFromSources({
    requestStatus: detail.status,
    recipient,
    fallback: session.firma_status,
  });

  return upsertSession(supabase, {
    id: session.id,
    tenant_id: session.tenant_id,
    worker_id: session.worker_id,
    onboarding_step_id: session.onboarding_step_id,
    application_id: session.application_id ?? null,
    recruiter_template_id: session.recruiter_template_id,
    firma_template_id: session.firma_template_id,
    firma_workspace_id: workspaceId,
    signing_request_id: signingRequestId,
    signing_request_user_id: recipient?.id ?? session.signing_request_user_id,
    firma_status: firmaStatus,
    iframe_url: iframeUrl ?? session.iframe_url,
  });
}

async function createSessionFromTemplate(
  supabase: SupabaseClient,
  input: EnsureFirmaSigningSessionInput,
  recruiterTemplateId: string,
  firmaTemplateId: string,
  templateName: string,
  workspaceId: string,
  applicationId: string | null
): Promise<WorkerFirmaSigningSessionRow> {
  const [prefill, fieldMappings] = await Promise.all([
    resolveFirmaSigningPrefillValues(supabase, {
      tenantId: input.tenantId,
      workerId: input.workerId,
      applicationId,
      address: input.applicantAddress,
      jobTitle: input.jobTitle,
    }),
    loadFirmaSigningTemplateFieldMappings(supabase, recruiterTemplateId),
  ]);

  const created = await createFirmaSigningSessionFromTemplate(
    {
      applicantEmail: input.applicantEmail,
      applicantFirstName: input.applicantFirstName,
      applicantLastName: input.applicantLastName,
      prefill,
      fieldMappings,
    },
    firmaTemplateId,
    templateName,
    workspaceId
  );

  return upsertSession(supabase, {
    tenant_id: input.tenantId,
    worker_id: input.workerId,
    onboarding_step_id: input.step.id,
    application_id: applicationId,
    recruiter_template_id: recruiterTemplateId,
    firma_template_id: firmaTemplateId,
    firma_workspace_id: workspaceId,
    signing_request_id: created.detail.id,
    signing_request_user_id: created.recipient?.id ?? null,
    firma_status: created.firmaStatus,
    iframe_url: created.iframeUrl,
  });
}

function shouldDiscardExistingSession(
  session: WorkerFirmaSigningSessionRow,
  workspaceId: string,
  recruiterTemplateId: string,
  firmaTemplateId: string
): boolean {
  return isFirmaSigningSessionStale({
    firmaStatus: session.firma_status,
    storedWorkspaceId: session.firma_workspace_id,
    effectiveWorkspaceId: workspaceId,
    recruiterTemplateId: session.recruiter_template_id,
    expectedRecruiterTemplateId: recruiterTemplateId,
    firmaTemplateId: session.firma_template_id,
    expectedFirmaTemplateId: firmaTemplateId,
  });
}

export async function ensureFirmaSigningSession(
  input: EnsureFirmaSigningSessionInput
): Promise<FirmaSigningSessionPayload> {
  assertValidApplicantEmailForSigning(input.applicantEmail);
  const workspaceId = await resolveWorkspaceForSigning(input.supabase, input.tenantId);
  const applicationId = await resolveSigningApplicationId(
    input.supabase,
    input.tenantId,
    input.workerId,
    input.applicationId
  );
  const { recruiterTemplateId, recruiterTemplate } = await resolveRecruiterTemplateForStep(
    input.supabase,
    input.tenantId,
    input.step,
    workspaceId
  );
  const firmaTemplateId = String(recruiterTemplate.firma_template_id);

  // Appearance sync is best-effort and can take many seconds when the workspace
  // api_key is missing. Do not block creating the signing session.
  void syncSigningWorkspaceBranding(input.supabase, input.tenantId, workspaceId);

  const existing = await loadExistingSession(
    input.supabase,
    input.workerId,
    input.step.id,
    applicationId
  );
  if (existing?.signing_request_id) {
    if (shouldDiscardExistingSession(existing, workspaceId, recruiterTemplateId, firmaTemplateId)) {
      await clearSigningSession(input.supabase, existing.id);
    } else {
      try {
        const refreshed = await refreshSessionFromFirma(
          input.supabase,
          input.step,
          existing,
          input.applicantEmail,
          workspaceId,
          { recruiterTemplateId, firmaTemplateId }
        );
        return sessionPayload(input.step, refreshed);
      } catch (err) {
        if (
          err instanceof FirmaOnboardingSigningError &&
          (err.code === "INVALID_SESSION" ||
            err.code === "IFRAME_UNAVAILABLE" ||
            err.code === "SIGNING_REQUEST_DRAFT")
        ) {
          await clearSigningSession(input.supabase, existing.id);
        } else if (err instanceof FirmaError && err.code === "NOT_FOUND") {
          await clearSigningSession(input.supabase, existing.id);
        } else if (err instanceof FirmaOnboardingSigningError && err.code === "SESSION_WORKSPACE_MISMATCH") {
          await clearSigningSession(input.supabase, existing.id);
        } else {
          throw err;
        }
      }
    }
  }

  try {
    const created = await createSessionFromTemplate(
      input.supabase,
      input,
      recruiterTemplateId,
      firmaTemplateId,
      recruiterTemplate.name ?? input.step.title,
      workspaceId,
      applicationId
    );
    return sessionPayload(input.step, created);
  } catch (err) {
    throw mapFirmaSigningCreateError(err);
  }
}

export async function syncFirmaSigningSessionStatus(
  input: SyncFirmaSigningSessionStatusInput
): Promise<FirmaSigningSessionPayload> {
  assertValidApplicantEmailForSigning(input.applicantEmail);
  const workspaceId = await resolveWorkspaceForSigning(input.supabase, input.tenantId);
  const applicationId = await resolveSigningApplicationId(
    input.supabase,
    input.tenantId,
    input.workerId,
    input.applicationId
  );
  const existing = await loadExistingSession(
    input.supabase,
    input.workerId,
    input.step.id,
    applicationId
  );
  if (!existing?.signing_request_id) {
    throw new FirmaOnboardingSigningError("Signing session not found", "INVALID_SESSION", 404);
  }

  if (isStoredFirmaWorkspaceMismatch(existing.firma_workspace_id, workspaceId)) {
    throw new FirmaOnboardingSigningError(
      "This signing session belongs to a different e-signature workspace",
      "SESSION_WORKSPACE_MISMATCH",
      409
    );
  }

  const signingRequestId =
    input.signingRequestId?.trim() || existing.signing_request_id;

  try {
    const refreshed = await pullSigningSessionStatusFromFirma(
      input.supabase,
      input.step,
      existing,
      input.applicantEmail,
      workspaceId,
      signingRequestId
    );
    return sessionPayload(input.step, refreshed);
  } catch (err) {
    if (err instanceof FirmaError && err.code === "NOT_FOUND") {
      throw new FirmaOnboardingSigningError(
        "The signing request is no longer valid",
        "INVALID_SESSION",
        410
      );
    }
    throw err;
  }
}

export function shouldCompleteOnboardingStepFromFirmaStatus(
  firmaStatus: string | null | undefined
): boolean {
  return isFirmaSigningComplete(firmaStatus);
}

/**
 * BUG-362: never treat Finish on a 0-field template as a completed signature.
 * Create already refuses empty templates; this blocks stale sessions from completing.
 */
export async function assertFirmaTemplateHasSigningFields(input: {
  firmaTemplateId: string | null | undefined;
  workspaceId: string;
}): Promise<void> {
  const firmaTemplateId = input.firmaTemplateId?.trim() || "";
  if (!firmaTemplateId) {
    throw new FirmaOnboardingSigningError(
      "This signature template is missing. Ask your recruiter to configure and publish the correct document.",
      "TEMPLATE_HAS_NO_FIELDS",
      409
    );
  }
  const fields = await listFirmaTemplateFields(firmaTemplateId, input.workspaceId);
  if (fields.length === 0) {
    throw new FirmaOnboardingSigningError(
      "This signature template has no signing fields. Ask your recruiter to configure and publish the correct document.",
      "TEMPLATE_HAS_NO_FIELDS",
      409
    );
  }
}

/** Poll Firma for signing status without a persisted worker session (draft preview). */
export async function syncFirmaSigningStatusByRequestId(input: {
  signingRequestId: string;
  applicantEmail: string;
  step: TenantOnboardingStep;
  tenantId: string;
  supabase: SupabaseClient;
  workspaceId?: string;
}): Promise<FirmaSigningSessionPayload> {
  if (!isFirmaConfigured()) {
    throw new FirmaOnboardingSigningError("The e-signature service is not configured", "FIRMA_NOT_CONFIGURED", 503);
  }

  const workspaceId =
    input.workspaceId ?? (await resolveWorkspaceForSigning(input.supabase, input.tenantId));

  try {
    const detail = await getFirmaSigningRequest(input.signingRequestId, workspaceId);
    const users =
      Array.isArray(detail.recipients) && detail.recipients.length > 0
        ? detail.recipients
        : await getFirmaSigningRequestUsers(input.signingRequestId, workspaceId);
    const recipient = resolveApplicantSigningRecipient(detail, input.applicantEmail, users);
    const iframeUrl = resolveFirmaSigningIframeUrl(recipient, recipient?.id ?? null);
    const firmaStatus = resolveFirmaSigningStatusFromSources({
      requestStatus: detail.status,
      recipient,
    });

    return sessionPayloadFromFirma(input.step, {
      signing_request_id: input.signingRequestId,
      signing_request_user_id: recipient?.id ?? null,
      iframe_url: iframeUrl,
      firma_status: firmaStatus,
      recruiter_template_id: getFirmaRecruiterTemplateId(input.step),
      firma_template_id: null,
    });
  } catch (err) {
    if (err instanceof FirmaError && err.code === "NOT_FOUND") {
      throw new FirmaOnboardingSigningError(
        "The signing request is no longer valid",
        "INVALID_SESSION",
        410
      );
    }
    throw err;
  }
}

export { getFirmaSigningSessionStaleReason, isFirmaSigningSessionStale };
