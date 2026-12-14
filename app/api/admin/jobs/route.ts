import { employmentTypesMatch } from "@/lib/jobs/employment-type";
import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { JobValidationError, jobValidationHttpStatus, JOB_STATUSES, type JobStatus } from "@/lib/jobs/types";
import { formatJobMutationFailure, jobMutationSchema } from "@/lib/jobs/validation";
import {
  bulkDeleteJobRequisitions,
  listInternalJobs,
  listJobPickerOptions,
  listJobReferenceOptions,
  openJobRequisition,
  parseBulkDeleteIds,
  publishExistingJob,
  saveJobRequisition,
  transitionJobStatus,
  unarchiveJobRequisition,
} from "@/lib/jobs/service";
import { normalizeJobRequisitionStatus } from "@/lib/jobs/job-status";
import { parseScreeningQuestionsFromBody } from "@/lib/jobs/screening-questions";
import { resolveStaffTenantId } from "@/lib/jobs/tenant";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { countApplicantListProfiles } from "@/lib/workers/count-unique-active-candidate-profiles";
import { TenantWaitlistedError } from "@/lib/service-area/errors";
import { isServiceAreaValidationCode } from "@/lib/service-area/http";
import { serviceAreaMessage } from "@/lib/service-area/copy";
import { formatApiError } from "@/lib/api/format-api-error";
import { isUuid } from "@/lib/validation/uuid";
import {
  matchesExternalJobScope,
  recordExternalUserAudit,
  resolveExternalUserAccess,
} from "@/lib/auth/external-users";
import {
  findSmbJobPayloadViolation,
  isSmbTenant,
  redactStaffingJobFields,
  smbEditionDeniedResponse,
} from "@/lib/tenant/smb-gating";

export const runtime = "nodejs";
/** Background Quick Match after a job-description edit runs in `after()` on this route. */
export const maxDuration = 300;

const STATUS_FILTER_VALUES = new Set([
  "draft",
  "open",
  "published",
  "paused",
  "filled",
  "closed",
  "archived",
]);

function parseJobStatusFilter(value: string | null): JobStatus | undefined {
  if (!value || !STATUS_FILTER_VALUES.has(value)) return undefined;
  return normalizeJobRequisitionStatus(value);
}

function parseTargetJobStatus(raw: unknown): JobStatus | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase();
  if (!(JOB_STATUSES as readonly string[]).includes(trimmed) && trimmed !== "published") {
    return null;
  }
  return normalizeJobRequisitionStatus(trimmed);
}

export async function GET(req: NextRequest) {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;
  const supabase = createServiceRoleClient();
  if (!supabase) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });

  try {
    const tenantId = await resolveStaffTenantId(supabase, auth);
    if (!tenantId) return NextResponse.json({ error: "No tenant selected" }, { status: 400 });
    const smb = await isSmbTenant(supabase, tenantId).catch(() => false);
    const externalAccess = await resolveExternalUserAccess(supabase, tenantId, auth.userId).catch(() => ({
      isExternal: false as const,
    }));

    if (externalAccess.isExternal) {
      void recordExternalUserAudit(supabase, {
        tenantId,
        actorUserId: auth.userId,
        action: "external_user.jobs.viewed",
        entityType: "job_requisition",
        access: externalAccess,
        request: req,
      });
    }

    if (req.nextUrl.searchParams.get("fields") === "reference") {
      const jobs = await listJobReferenceOptions(supabase, tenantId);
      const scopedJobs = externalAccess.isExternal
        ? jobs.filter((job) => matchesExternalJobScope(externalAccess, job as Record<string, unknown>))
        : jobs;
      return NextResponse.json({ jobs: smb ? scopedJobs.map((job) => redactStaffingJobFields(job)) : scopedJobs });
    }
    if (req.nextUrl.searchParams.get("fields") === "picker") {
      const jobs = await listJobPickerOptions(supabase, tenantId);
      const scopedJobs = externalAccess.isExternal
        ? jobs.filter((job) => matchesExternalJobScope(externalAccess, job as Record<string, unknown>))
        : jobs;
      return NextResponse.json({ jobs: smb ? scopedJobs.map((job) => redactStaffingJobFields(job)) : scopedJobs });
    }

    const status = parseJobStatusFilter(req.nextUrl.searchParams.get("status"));
    const [jobs, tenantResult, totalCandidateCount] = await Promise.all([
      listInternalJobs(supabase, tenantId, {
        status,
        professionId: req.nextUrl.searchParams.get("professionId") || undefined,
        employmentType: req.nextUrl.searchParams.get("employmentType") || undefined,
        createdBy: req.nextUrl.searchParams.get("createdBy") || undefined,
      }),
      supabase.from("tenants").select("slug, subdomain").eq("id", tenantId).maybeSingle(),
      countApplicantListProfiles(supabase, tenantId),
    ]);
    if (tenantResult.error) throw tenantResult.error;
    const tenantSlug = String(tenantResult.data?.slug ?? tenantResult.data?.subdomain ?? "")
      .trim()
      .toLowerCase();
    const scopedJobs = externalAccess.isExternal
      ? jobs.filter((job) => matchesExternalJobScope(externalAccess, job as unknown as Record<string, unknown>))
      : jobs;
    return NextResponse.json({
      jobs: smb ? scopedJobs.map((job) => redactStaffingJobFields(job as unknown as Record<string, unknown>)) : scopedJobs,
      tenantId,
      tenantSlug: tenantSlug || null,
      totalCandidateCount,
    });
  } catch (error) {
    return NextResponse.json(
      { error: formatApiError(error, "Failed to load jobs") },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;
  const supabase = createServiceRoleClient();
  if (!supabase) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });

  const raw = await req.json().catch(() => null);
  const rawRecord = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const action = typeof rawRecord.action === "string" ? rawRecord.action : "";
  const jobId = typeof rawRecord.jobId === "string" ? rawRecord.jobId.trim() : "";

  try {
    const tenantId = await resolveStaffTenantId(supabase, auth);
    if (!tenantId) return NextResponse.json({ error: "No tenant selected" }, { status: 400 });

    if (
      (action === "cancel" ||
        action === "unpublish" ||
        action === "close" ||
        action === "archive" ||
        action === "unarchive" ||
        action === "pause" ||
        action === "resume" ||
        action === "fill" ||
        action === "set_status") &&
      !jobId
    ) {
      return NextResponse.json({ error: "Job ID is required" }, { status: 400 });
    }

    const hasJobPayload = rawRecord.job != null && typeof rawRecord.job === "object";
    if (action === "cancel") {
      if (rawRecord.reason !== undefined && (typeof rawRecord.reason !== "string" || rawRecord.reason.length > 500)) return NextResponse.json({ error: "Cancellation reason must be at most 500 characters." }, { status: 400 });
      const result = await transitionJobStatus(supabase, tenantId, auth.userId, jobId, "closed", { cancellationReason: typeof rawRecord.reason === "string" ? rawRecord.reason : "Canceled by staff" });
      return NextResponse.json({ job: result });
    }

    // List-page republish: action=publish + jobId, no job body.
    // Create/edit "Save and Publish": action=publish + job body (+ optional jobId).
    if (action === "publish" && !hasJobPayload) {
      if (!jobId) {
        return NextResponse.json({ error: "Job ID is required" }, { status: 400 });
      }
      const result = await publishExistingJob(supabase, tenantId, auth.userId, jobId);
      return NextResponse.json({ job: result });
    }

    if (action === "unarchive") {
      const result = await unarchiveJobRequisition(supabase, tenantId, auth.userId, jobId);
      return NextResponse.json({ job: result });
    }

    if (action === "set_status") {
      const target = parseTargetJobStatus(rawRecord.status);
      if (!target) {
        return NextResponse.json({ error: "Valid status is required" }, { status: 400 });
      }
      if (target === "open") {
        const result = await openJobRequisition(supabase, tenantId, auth.userId, jobId);
        return NextResponse.json({ job: result });
      }
      const result = await transitionJobStatus(supabase, tenantId, auth.userId, jobId, target);
      return NextResponse.json({ job: result });
    }

    if (
      action === "unpublish" ||
      action === "close" ||
      action === "archive" ||
      action === "pause" ||
      action === "resume" ||
      action === "fill"
    ) {
      if (action === "resume") {
        const result = await openJobRequisition(supabase, tenantId, auth.userId, jobId);
        return NextResponse.json({ job: result });
      }
      const status: JobStatus =
        action === "unpublish"
          ? "draft"
          : action === "close"
            ? "closed"
            : action === "archive"
              ? "archived"
              : action === "pause"
                ? "paused"
                : "filled";
      const result = await transitionJobStatus(supabase, tenantId, auth.userId, jobId, status);
      return NextResponse.json({ job: result });
    }

    const parsed = jobMutationSchema.safeParse(raw);
    if (!parsed.success) {
      const failure = formatJobMutationFailure(parsed.error);
      console.error(
        "job mutation rejected",
        parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          code: issue.code,
          message: issue.message,
        }))
      );
      return NextResponse.json(failure, { status: 400 });
    }

    const smb = await isSmbTenant(supabase, tenantId);

    // SMB: the company is always the employer on record. Keep any stored employer name
    // (hidden, never deleted) instead of trusting the hidden form value.
    let storedEmployerOfRecord: string | null = null;
    let storedEmploymentType: string | null = null;
    if (smb && jobId) {
      const { data: existing, error: existingError } = await supabase
        .from("job_requisitions")
        .select("employer_of_record, employment_type")
        .eq("tenant_id", tenantId)
        .eq("id", jobId)
        .maybeSingle();
      if (existingError) throw existingError;
      storedEmployerOfRecord =
        typeof existing?.employer_of_record === "string" ? existing.employer_of_record : null;
      storedEmploymentType =
        typeof existing?.employment_type === "string" ? existing.employment_type : null;
    }

    if (smb) {
      const violation = findSmbJobPayloadViolation({
        ...parsed.data.job,
        // A job saved before a switch to SMB keeps its stored type (FSD 5.3: hidden, never
        // deleted); only a new RnR / EOR choice is refused.
        employmentType: employmentTypesMatch(parsed.data.job.employmentType, storedEmploymentType)
          ? null
          : parsed.data.job.employmentType,
      });
      if (violation) {
        return smbEditionDeniedResponse(violation);
      }
    }

    const jobInput = smb
      ? {
          ...parsed.data.job,
          sourceType: "Internal" as const,
          placementType: "Internal" as const,
          eorType: null,
          isEmployerOnRecord: true,
          employerOfRecord: storedEmployerOfRecord,
        }
      : parsed.data.job;

    const result = await saveJobRequisition(supabase, tenantId, auth.userId, jobInput, {
      jobId: jobId || undefined,
      publish: parsed.data.action === "publish",
      expectedUpdatedAt: parsed.data.expectedUpdatedAt,
      idempotencyKey: !jobId && isUuid(req.headers.get("x-idempotency-key") || "") ? req.headers.get("x-idempotency-key")! : undefined,
      confirmRoutingChange: rawRecord.confirmRoutingChange === true,
      confirmWorkflowChange: rawRecord.confirmWorkflowChange === true,
      updateExistingApplicantsWorkflow: rawRecord.updateExistingApplicantsWorkflow === true,
      resetToAutomatic: rawRecord.resetToAutomatic === true,
      overrideWorkflowId:
        typeof rawRecord.overrideWorkflowId === "string"
          ? rawRecord.overrideWorkflowId.trim() || null
          : rawRecord.overrideWorkflowId === null
            ? null
            : undefined,
      screeningQuestions: parseScreeningQuestionsFromBody(rawRecord.screeningQuestions),
    });
    return NextResponse.json(
      smb && result.job && typeof result.job === "object"
        ? { ...result, job: redactStaffingJobFields(result.job as Record<string, unknown>) }
        : result,
      { status: jobId ? 200 : 201 }
    );
  } catch (error) {
    if (error instanceof JobValidationError) {
      const field = Object.keys(error.fieldErrors)[0] || "location";
      const messageKey = isServiceAreaValidationCode(error.code)
        ? "location_not_enabled"
        : undefined;
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
          messageKey,
          field,
          fieldErrors: error.fieldErrors,
          details: error.details ?? undefined,
        },
        { status: jobValidationHttpStatus(error) }
      );
    }
    if (error instanceof TenantWaitlistedError) {
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
          messageKey: "signup_waitlist",
          field: "worksite_state",
          fieldErrors: { location: serviceAreaMessage("signup_waitlist") },
        },
        { status: 422 }
      );
    }
    return NextResponse.json(
      { error: formatApiError(error, "Failed to save job") },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;
  const supabase = createServiceRoleClient();
  if (!supabase) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });

  try {
    const tenantId = await resolveStaffTenantId(supabase, auth);
    if (!tenantId) return NextResponse.json({ error: "No tenant selected" }, { status: 400 });

    const body = (await req.json().catch(() => null)) as { ids?: unknown } | null;
    const ids = parseBulkDeleteIds(body?.ids);
    if (!ids.length) {
      return NextResponse.json({ error: "At least one job id is required" }, { status: 400 });
    }

    const { deletedIds } = await bulkDeleteJobRequisitions(supabase, tenantId, ids);
    if (!deletedIds.length) {
      return NextResponse.json({ error: "No jobs were deleted" }, { status: 404 });
    }

    return NextResponse.json({ deletedIds, count: deletedIds.length });
  } catch (error) {
    return NextResponse.json(
      { error: formatApiError(error, "Failed to delete jobs") },
      { status: 500 }
    );
  }
}
