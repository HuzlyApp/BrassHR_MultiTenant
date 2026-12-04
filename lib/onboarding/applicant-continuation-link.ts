import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { APPLICATION_ROUTES } from "@/lib/onboarding/application-routes";
import { applicantStepHasNavigableScreen } from "@/lib/onboarding/applicant-step-navigability";
import { computeCandidateOnboardingFrontier } from "@/lib/onboarding/candidate-onboarding-projection";
import {
  buildProgressStatusMaps,
  computeMaxAllowedStepIndexFromProgress,
} from "@/lib/onboarding/compute-max-allowed-from-progress";
import { ensureWorkerOnboardingProgress } from "@/lib/onboarding/ensure-worker-progress";
import { isUploadResumeStep } from "@/lib/onboarding/enforce-upload-resume-first";
import { resolveApplicantNavBoundaries } from "@/lib/onboarding/farthest-reached-step";
import { loadTenantOnboardingConfig } from "@/lib/onboarding/load-tenant-config";
import { routeForApplicantStep } from "@/lib/onboarding/step-routes";
import { getEnabledTenantSteps } from "@/lib/onboarding/tenant-step-navigation";
import type { OnboardingStepType, TenantOnboardingStep } from "@/lib/onboarding/types";
import { isWorkerPerformableStep } from "@/lib/onboarding/workflow-settings";
import { resolveApplicantEmailOrigin } from "@/lib/email/applicant-public-origin";
import { withTenant } from "@/lib/tenant/with-tenant";
import { pickTenantVanityLabel } from "@/lib/tenant/tenant-vanity-url";

function candidateStepIncomplete(status: string | null | undefined): boolean {
  const value = String(status ?? "pending").trim().toLowerCase();
  return value !== "completed" && value !== "skipped" && value !== "not_applicable";
}

async function applicationHasResumeFile(
  supabase: SupabaseClient,
  params: { tenantId: string; workerId: string; applicationId: string }
): Promise<boolean> {
  const { data, error } = await supabase
    .from("worker_resumes")
    .select("id")
    .eq("tenant_id", params.tenantId)
    .eq("worker_id", params.workerId)
    .eq("job_application_id", params.applicationId)
    .is("deleted_at", null)
    .limit(1)
    .maybeSingle();
  if (error) return false;
  return Boolean(data?.id);
}

function waitingOrDonePath(
  params: {
    activePhase: string;
    tenantSlug?: string | null;
    applicationId?: string | null;
    jobToken?: string | null;
  }
): ApplicantContinuationTarget {
  const completion =
    params.activePhase === "post_hire" || params.activePhase === "completed"
      ? "post_hire"
      : "pre_hire";
  const search = new URLSearchParams({ completion });
  if (params.tenantSlug?.trim()) search.set("tenant", params.tenantSlug.trim().toLowerCase());
  const path = withApplicationQuery(
    `${APPLICATION_ROUTES.applicationStatus}?${search.toString()}`,
    {
      applicationId: params.applicationId,
      jobToken: params.jobToken,
    }
  );
  return { path, stepKey: null, stepType: null };
}

function firstActionableCandidateStep(params: {
  enabled: TenantOnboardingStep[];
  statusById: Map<string, string>;
  maxAllowedStepIndex: number;
}): TenantOnboardingStep | null {
  for (let index = 0; index < params.enabled.length; index++) {
    if (index + 1 > params.maxAllowedStepIndex) break;
    const step = params.enabled[index]!;
    if (!isWorkerPerformableStep(step)) continue;
    if (!applicantStepHasNavigableScreen(step, params.enabled)) continue;
    if (!candidateStepIncomplete(params.statusById.get(step.id))) continue;
    return step;
  }
  return null;
}

const DEFAULT_EXPIRY_HOURS = 72;
const TOKEN_BYTES = 32;

export type ContinuationReason =
  | "onboarding_reminder"
  | "application_status"
  | "resume_continuation"
  | "welcome"
  | "manual_notification"
  | "placement_accepted"
  | "step_ready";

type WorkerContinuationRow = {
  id: string;
  tenant_id: string;
  user_id: string | null;
};

type TenantSlugRow = {
  slug: string | null;
  subdomain?: string | null;
};

export type ApplicantContinuationTarget = {
  path: string;
  stepKey: string | null;
  stepType: OnboardingStepType | null;
};

export type ApplicantContinuationLinkResult = {
  id: string;
  url: string;
  target: ApplicantContinuationTarget;
  expiresAt: string;
};

export function hashContinuationToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function expiryHours(): number {
  const raw = Number(process.env.APPLICANT_CONTINUATION_LINK_TTL_HOURS);
  return Number.isFinite(raw) && raw > 0 ? Math.min(raw, 24 * 14) : DEFAULT_EXPIRY_HOURS;
}

function pickTenantSlug(row: TenantSlugRow | null, fallback?: string | null): string | null {
  return pickTenantVanityLabel({
    subdomain: row?.subdomain,
    slug: row?.slug ?? fallback,
  });
}

function withApplicationQuery(
  path: string,
  params: { applicationId?: string | null; jobToken?: string | null }
): string {
  const [pathname, existing] = path.split("?");
  const search = new URLSearchParams(existing ?? "");
  if (params.applicationId) search.set("applicationId", params.applicationId);
  if (params.jobToken) search.set("job_token", params.jobToken);
  const qs = search.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

async function loadPublicJobToken(
  supabase: SupabaseClient,
  tenantId: string,
  jobRequisitionId: string | null | undefined
): Promise<string | null> {
  if (!jobRequisitionId) return null;
  const { data } = await supabase
    .from("job_requisitions")
    .select("public_job_token")
    .eq("id", jobRequisitionId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  const token = (data as { public_job_token?: string | null } | null)?.public_job_token;
  return typeof token === "string" && token.trim() ? token.trim() : null;
}

export async function resolveApplicantContinuationTarget(
  supabase: SupabaseClient,
  params: {
    workerId: string;
    tenantId: string;
    tenantSlug?: string | null;
    applicationId?: string | null;
    jobToken?: string | null;
    targetStepKey?: string | null;
  }
): Promise<ApplicantContinuationTarget> {
  const { resolveApplicationWorkflowPhase } = await import(
    "@/lib/onboarding/resolve-application-workflow-phase"
  );
  const { applyApplicantConfigFilters } = await import("@/lib/onboarding/filter-applicant-steps");

  const phaseRecord = await resolveApplicationWorkflowPhase(supabase, {
    tenantId: params.tenantId,
    workerId: params.workerId,
    applicationId: params.applicationId,
    jobToken: params.jobToken,
  });
  const activePhase = phaseRecord?.phase ?? "pre_hire";
  // Without job_token the portal loads the wrong workflow and live applicants
  // are redirected to the public jobs board.
  const jobToken =
    params.jobToken?.trim() ||
    (await loadPublicJobToken(supabase, params.tenantId, phaseRecord?.jobRequisitionId));

  let config = await loadTenantOnboardingConfig(supabase, params.tenantId, {
    workerFacing: true,
  });
  if (jobToken) {
    const {
      loadApplicantConfigForExistingApplication,
      loadApplicantConfigForJobToken,
    } = await import("@/lib/onboarding/load-config-for-job-workflow");
    try {
      const jobConfig = await loadApplicantConfigForJobToken(
        supabase,
        params.tenantSlug ?? null,
        jobToken
      );
      config = jobConfig.config;
    } catch {
      if (params.applicationId) {
        const existingConfig = await loadApplicantConfigForExistingApplication(supabase, {
          tenantId: params.tenantId,
          tenantSlug: params.tenantSlug ?? null,
          workerId: params.workerId,
          applicationId: params.applicationId,
        }).catch(() => null);
        if (existingConfig?.config) {
          config = existingConfig.config;
        }
      }
      // Keep tenant published config when the job token is stale and no job workflow exists.
    }
  }
  config = config ? applyApplicantConfigFilters(config, { activePhase }) : config;
  const enabled = getEnabledTenantSteps(config);
  const applicationId = params.applicationId ?? phaseRecord?.applicationId ?? null;
  const progress = await ensureWorkerOnboardingProgress(
    supabase,
    params.workerId,
    params.tenantId,
    applicationId
  );
  const statusById = buildProgressStatusMaps(enabled, progress);

  // Portal resume uploads can attach a file without marking the workflow resume step complete.
  // Treat that evidence as done so "Open required tasks" never reopens Step 1.
  if (applicationId) {
    const hasResume = await applicationHasResumeFile(supabase, {
      tenantId: params.tenantId,
      workerId: params.workerId,
      applicationId,
    });
    if (hasResume) {
      for (const step of enabled) {
        if (isUploadResumeStep(step) && candidateStepIncomplete(statusById.get(step.id))) {
          statusById.set(step.id, "completed");
        }
      }
    }
  }

  const progressForFrontier = {
    ...progress,
    steps: progress.steps.map((row) => {
      const override = statusById.get(row.onboarding_step_id);
      return override && override !== row.status ? { ...row, status: override as typeof row.status } : row;
    }),
  };
  for (const step of enabled) {
    if (!statusById.has(step.id)) continue;
    const status = statusById.get(step.id)!;
    if (!progressForFrontier.steps.some((row) => row.onboarding_step_id === step.id)) {
      progressForFrontier.steps.push({
        onboarding_step_id: step.id,
        status: status as "completed",
        completed_at: status === "completed" ? new Date().toISOString() : null,
        data: {},
      });
    }
  }

  const frontier = config?.candidateEngineOrder?.length
    ? computeCandidateOnboardingFrontier({
        engineOrder: config.candidateEngineOrder,
        candidateSteps: enabled,
        progress: progressForFrontier,
      })
    : {
        maxAllowedStepIndex: computeMaxAllowedStepIndexFromProgress(enabled, progressForFrontier),
        waitingOnInternal: false,
      };
  const { farthestReachedIndex } = resolveApplicantNavBoundaries(
    enabled,
    progressForFrontier,
    frontier.maxAllowedStepIndex
  );
  // Recruiter gates must not be bypassed by a previously reached farther index.
  const maxAllowedStepIndex = frontier.waitingOnInternal
    ? frontier.maxAllowedStepIndex
    : Math.max(frontier.maxAllowedStepIndex, farthestReachedIndex, 1);

  const requestedKey = params.targetStepKey?.trim();
  const requestedKeyBare = requestedKey?.replace(/^step-/, "") ?? "";
  const requestedStep = requestedKey
    ? enabled.find(
        (step) =>
          step.step_key === requestedKey ||
          step.step_key === requestedKeyBare ||
          String(step.metadata?.workflow_node_id ?? "").trim() === requestedKey ||
          String(step.metadata?.workflow_step_id ?? "").trim() === requestedKey ||
          step.id === requestedKey
      )
    : undefined;
  // Honor the emailed step only while it is still incomplete; otherwise advance to the
  // live frontier so refresh / re-open never dumps the candidate on a finished step.
  const honorRequested =
    requestedStep &&
    candidateStepIncomplete(statusById.get(requestedStep.id)) &&
    isWorkerPerformableStep(requestedStep)
      ? requestedStep
      : undefined;

  const target =
    honorRequested ??
    firstActionableCandidateStep({
      enabled,
      statusById,
      maxAllowedStepIndex,
    });

  const applicationQuery = {
    applicationId,
    jobToken: jobToken || null,
  };

  // No remaining candidate-owned work (or blocked on recruiter): never reopen a completed step.
  if (!target) {
    return waitingOrDonePath({
      activePhase,
      tenantSlug: params.tenantSlug,
      applicationId,
      jobToken: jobToken || null,
    });
  }

  return {
    path: withApplicationQuery(routeForApplicantStep(target, params.tenantSlug), applicationQuery),
    stepKey: target.step_key,
    stepType: target.step_type,
  };
}

export async function createApplicantContinuationLink(
  supabase: SupabaseClient,
  params: {
    workerId: string;
    tenantId: string;
    origin: string;
    reason?: ContinuationReason;
    markSent?: boolean;
    tenantSlug?: string | null;
    metadata?: Record<string, unknown>;
    applicationId?: string | null;
    jobToken?: string | null;
    targetStepKey?: string | null;
  }
): Promise<ApplicantContinuationLinkResult | null> {
  const { data: worker, error: workerError } = await supabase
    .from("worker")
    .select("id, tenant_id, user_id")
    .eq("id", params.workerId)
    .maybeSingle();

  if (workerError) throw workerError;
  const workerRow = worker as WorkerContinuationRow | null;
  if (!workerRow?.id || String(workerRow.tenant_id) !== params.tenantId) return null;

  const { data: tenant, error: tenantError } = await supabase
    .from("tenants")
    .select("slug, subdomain")
    .eq("id", params.tenantId)
    .maybeSingle();

  if (tenantError) throw tenantError;
  const tenantSlug = pickTenantSlug((tenant as TenantSlugRow | null) ?? null, params.tenantSlug);
  const applicationId =
    params.applicationId?.trim() ||
    (typeof params.metadata?.applicationId === "string" ? params.metadata.applicationId.trim() : "") ||
    null;
  const target = await resolveApplicantContinuationTarget(supabase, {
    workerId: params.workerId,
    tenantId: params.tenantId,
    tenantSlug,
    applicationId,
    jobToken: params.jobToken,
    targetStepKey: params.targetStepKey,
  });

  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  const tokenHash = hashContinuationToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + expiryHours() * 60 * 60 * 1000).toISOString();

  const { data: inserted, error: insertError } = await supabase
    .from("applicant_continuation_links")
    .insert({
      tenant_id: params.tenantId,
      worker_id: params.workerId,
      applicant_user_id: workerRow.user_id,
      ...(applicationId ? { application_id: applicationId } : {}),
      token_hash: tokenHash,
      target_path: target.path,
      target_step_key: target.stepKey,
      target_step_type: target.stepType,
      reason: params.reason ?? "onboarding_reminder",
      sent_at: params.markSent ? now.toISOString() : null,
      expires_at: expiresAt,
      metadata: {
        ...(params.metadata ?? {}),
        ...(applicationId ? { applicationId } : {}),
      },
    })
    .select("id")
    .single();

  if (insertError) throw insertError;
  const insertedRow = inserted as { id: string };

  const publicOrigin = resolveApplicantEmailOrigin(
    params.origin,
    tenantSlug ?? params.tenantSlug ?? ""
  );
  const url = new URL("/application/continue", publicOrigin);
  url.searchParams.set("token", token);

  return {
    id: insertedRow.id,
    url: url.toString(),
    target,
    expiresAt,
  };
}
