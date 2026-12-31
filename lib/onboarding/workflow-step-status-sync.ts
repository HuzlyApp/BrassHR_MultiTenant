import type { SupabaseClient } from "@supabase/supabase-js";
import {
  changeApplicationStatus,
  listApplicationStatuses,
  listApplicationStatusStageLanes,
} from "@/lib/jobs/application-statuses";
import { selectWorkflowScopedLaneRows } from "@/lib/jobs/application-statuses/stage-status-lanes";
import { hireStageForStepKey, PRE_HIRE_FIGMA_STAGES } from "@/lib/onboarding/hire-stage-catalog";
import { isInterviewStep } from "@/lib/onboarding/interview-step";
import { RECRUITER_SCREENING_STEP_TYPE } from "@/lib/onboarding/recruiter-screening-progress";

const DONE_STEP_STATUSES = new Set(["completed", "skipped"]);

const TERMINAL_STATUS_KEYS = new Set([
  "rejected",
  "withdrawn",
  "archived",
  "hired",
]);

const TERMINAL_STATUS_NAMES = new Set([
  "rejected",
  "withdrawn",
  "archived",
  "hired",
  "not a fit",
  "disqualified / not a fit",
  "application closed",
  "close application",
  "close applcation",
  "candidate rejected",
  "candidate withdrew",
  "candidate_withdrew",
  "position closed",
]);

export type WorkflowStatusSyncStep = {
  title: string;
  stepType: string;
  stepKey?: string | null;
  stageName?: string | null;
  status: string;
  required?: boolean;
  phase?: string | null;
  position?: number | null;
};

export type WorkflowStatusSyncStatus = {
  id: string;
  name: string;
  systemKey?: string | null;
  isActive?: boolean;
};

export type WorkflowStatusSyncLane = {
  stageName: string;
  statusId: string;
  lane: string;
  sortOrder: number;
  workflowId?: string | null;
};

type RankedStatus = {
  status: WorkflowStatusSyncStatus;
  rank: number;
};

function compactName(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function stemCompact(value: string): string {
  return compactName(value)
    .replace(/submitted/g, "submit")
    .replace(/approved/g, "approval")
    .replace(/completed/g, "complete")
    .replace(/verified/g, "verify");
}

export function canonicalPreHireStageName(stageName: string | null | undefined): string | null {
  const raw = String(stageName ?? "").trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (lower === "offer and agreement") return "Offer & Agreement";
  return PRE_HIRE_FIGMA_STAGES.find((stage) => stage.toLowerCase() === lower) ?? raw;
}

export function resolveWorkflowStepStage(step: WorkflowStatusSyncStep): string | null {
  return (
    canonicalPreHireStageName(step.stageName) ??
    canonicalPreHireStageName(hireStageForStepKey(step.stepType, "pre_hire")) ??
    canonicalPreHireStageName(hireStageForStepKey(step.stepKey, "pre_hire"))
  );
}

export function isTerminalApplicationStatus(status: {
  name?: string | null;
  systemKey?: string | null;
}): boolean {
  const key = String(status.systemKey ?? "").trim().toLowerCase();
  const name = String(status.name ?? "").trim().toLowerCase();
  return TERMINAL_STATUS_KEYS.has(key) || TERMINAL_STATUS_NAMES.has(name);
}

function stemmedTokens(value: string): string[] {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .map((token) =>
      token
        .replace(/^submitted$/, "submit")
        .replace(/^approved$/, "approval")
        .replace(/^completed$/, "complete")
        .replace(/^verified$/, "verify")
    )
    .filter((token) => token && !["to", "the", "a", "and", "or", "for"].includes(token));
}

export function statusMatchesCompletedStep(statusName: string, stepTitle: string): boolean {
  const statusKey = stemCompact(statusName);
  const stepKey = stemCompact(stepTitle);
  if (!statusKey || !stepKey) return false;
  if (statusKey === stepKey) return true;
  if (statusKey.startsWith(stepKey) && /complete|approval|submit/.test(statusKey.slice(stepKey.length))) {
    return true;
  }
  if (stepKey.startsWith(statusKey) && statusKey.length >= 8) return true;
  const statusTokens = stemmedTokens(statusName);
  const stepTokens = new Set(stemmedTokens(stepTitle));
  return statusTokens.length >= 2 && statusTokens.every((token) => stepTokens.has(token));
}

function isPreHireStep(step: WorkflowStatusSyncStep): boolean {
  const phase = String(step.phase ?? "pre_hire").trim().toLowerCase();
  return phase !== "post_hire";
}

function isStepDone(step: WorkflowStatusSyncStep): boolean {
  return DONE_STEP_STATUSES.has(String(step.status ?? "").trim().toLowerCase());
}

export function isWorkflowStageComplete(
  steps: readonly WorkflowStatusSyncStep[],
  stageName: string
): boolean {
  const stageSteps = steps.filter(
    (step) => isPreHireStep(step) && resolveWorkflowStepStage(step) === stageName
  );
  const required = stageSteps.filter((step) => step.required !== false);
  const gated = required.length > 0 ? required : stageSteps;
  return gated.length > 0 && gated.every(isStepDone);
}

function happyPathStatusesForStage(input: {
  stageName: string;
  statuses: readonly WorkflowStatusSyncStatus[];
  lanes: readonly WorkflowStatusSyncLane[];
  workflowId?: string | null;
}): WorkflowStatusSyncStatus[] {
  const stageLanes = input.lanes.filter(
    (lane) => canonicalPreHireStageName(lane.stageName) === input.stageName
  );
  const scoped = selectWorkflowScopedLaneRows(stageLanes, input.workflowId).rows;
  const byId = new Map(input.statuses.map((status) => [status.id, status]));
  return scoped
    .filter((lane) => lane.lane === "happy_path")
    .sort((a, b) => a.sortOrder - b.sortOrder || a.statusId.localeCompare(b.statusId))
    .map((lane) => byId.get(lane.statusId))
    .filter((status): status is WorkflowStatusSyncStatus => Boolean(status && status.isActive !== false));
}

function findActiveStatusByNames(
  statuses: readonly WorkflowStatusSyncStatus[],
  names: readonly string[]
): WorkflowStatusSyncStatus | null {
  const wanted = names.map(compactName);
  return (
    statuses.find(
      (status) => status.isActive !== false && wanted.includes(compactName(status.name))
    ) ?? null
  );
}

function catalogCompletionFallback(input: {
  step: WorkflowStatusSyncStep;
  stageName: string;
  statuses: readonly WorkflowStatusSyncStatus[];
}): WorkflowStatusSyncStatus | null {
  const haystack = `${input.step.stepType} ${input.step.stepKey ?? ""} ${input.step.title}`;
  if (
    input.step.stepType === RECRUITER_SCREENING_STEP_TYPE ||
    /screening/i.test(haystack)
  ) {
    return (
      findActiveStatusByNames(input.statuses, ["Screening Complete", "Initial Screening Complete"]) ??
      input.statuses.find((status) => status.systemKey === "reviewing" && status.isActive !== false) ??
      null
    );
  }
  if (isInterviewStep(input.step) && !/follow[\s_-]*up/i.test(haystack)) {
    return findActiveStatusByNames(input.statuses, ["Interview Complete", "Interview Completed"]);
  }
  if (input.step.stepType === "internal-select" || /internal.?select/i.test(haystack)) {
    return findActiveStatusByNames(input.statuses, ["Qualified", "Selected"]);
  }
  if (input.step.stepType === "submit-to-msp" || /submit to msp/i.test(haystack)) {
    return findActiveStatusByNames(input.statuses, [
      "Submitted to MSP",
      "Submitted for MSP Review",
    ]);
  }
  if (input.step.stepType === "submit-to-client" || /submit to client/i.test(haystack)) {
    return findActiveStatusByNames(input.statuses, ["Submitted to Client", "Presented to Client"]);
  }
  if (
    input.step.stepType === "authorization-esign" ||
    input.step.stepType === "conditional-offer" ||
    /conditional.?offer|authorization/i.test(haystack)
  ) {
    return findActiveStatusByNames(input.statuses, [
      "Conditional Offer",
      "Conditional Offer Sent",
      "Authorization Signed",
    ]);
  }
  if (
    input.step.stepType === "manager-facility-approval" ||
    /client.*approval|facility approval/i.test(haystack)
  ) {
    return findActiveStatusByNames(input.statuses, ["Client Approved", "Selected by MSP Client"]);
  }
  return findActiveStatusByNames(input.statuses, [
    `${input.stageName} Complete`,
    `${input.stageName} Completed`,
  ]);
}

export function resolveStatusForCompletedWorkflowStep(input: {
  step: WorkflowStatusSyncStep;
  steps: readonly WorkflowStatusSyncStep[];
  statuses: readonly WorkflowStatusSyncStatus[];
  lanes: readonly WorkflowStatusSyncLane[];
  workflowId?: string | null;
}): WorkflowStatusSyncStatus | null {
  if (!isPreHireStep(input.step) || !isStepDone(input.step)) return null;
  const stageName = resolveWorkflowStepStage(input.step);
  if (!stageName) return null;

  const happyPath = happyPathStatusesForStage({
    stageName,
    statuses: input.statuses,
    lanes: input.lanes,
    workflowId: input.workflowId,
  });
  const matched = happyPath.find((status) => statusMatchesCompletedStep(status.name, input.step.title));
  if (matched) return matched;

  if (isWorkflowStageComplete(input.steps, stageName) && happyPath.length > 0) {
    return happyPath[happyPath.length - 1] ?? null;
  }

  return catalogCompletionFallback({
    step: input.step,
    stageName,
    statuses: input.statuses,
  });
}

export function rankApplicationStatuses(input: {
  statuses: readonly WorkflowStatusSyncStatus[];
  lanes: readonly WorkflowStatusSyncLane[];
  workflowId?: string | null;
}): RankedStatus[] {
  const ranked: RankedStatus[] = [];
  const seen = new Set<string>();
  let rank = 0;

  for (const status of input.statuses) {
    if (status.systemKey === "new" || compactName(status.name) === "newnotcontacted") {
      ranked.push({ status, rank });
      seen.add(status.id);
    }
  }
  rank += 1;

  for (const stageName of PRE_HIRE_FIGMA_STAGES) {
    const happyPath = happyPathStatusesForStage({
      stageName,
      statuses: input.statuses,
      lanes: input.lanes,
      workflowId: input.workflowId,
    });
    const completion = findActiveStatusByNames(input.statuses, [
      `${stageName} Complete`,
      `${stageName} Completed`,
      stageName === "Screening" ? "Initial Screening Complete" : "",
      stageName === "Interview" ? "Interview Complete" : "",
      stageName === "Interview" ? "Interview Completed" : "",
    ].filter(Boolean));
    happyPath.forEach((status, index) => {
      if (index === happyPath.length - 1 && completion && !seen.has(completion.id) && completion.id !== status.id) {
        ranked.push({ status: completion, rank });
        seen.add(completion.id);
        rank += 1;
      }
      if (seen.has(status.id)) return;
      ranked.push({ status, rank });
      seen.add(status.id);
      rank += 1;
    });
    if (completion && !seen.has(completion.id)) {
      ranked.push({ status: completion, rank });
      seen.add(completion.id);
      rank += 1;
    }
    if (stageName === "Interview") {
      for (const name of ["Qualified", "Selected"]) {
        const extra = findActiveStatusByNames(input.statuses, [name]);
        if (extra && !seen.has(extra.id)) {
          ranked.push({ status: extra, rank });
          seen.add(extra.id);
          rank += 1;
        }
      }
    }
  }

  return ranked;
}

function rankOf(
  ranked: readonly RankedStatus[],
  status: { id?: string | null; name?: string | null; systemKey?: string | null }
): number | null {
  if (status.id) {
    const byId = ranked.find((row) => row.status.id === status.id);
    if (byId) return byId.rank;
  }
  if (status.systemKey === "new" || compactName(status.name) === "newnotcontacted") return 0;
  const byName = ranked.find((row) => compactName(row.status.name) === compactName(status.name));
  return byName?.rank ?? null;
}

export function shouldAdvanceToWorkflowStatus(input: {
  current: { id?: string | null; name?: string | null; systemKey?: string | null } | null;
  target: WorkflowStatusSyncStatus;
  ranked: readonly RankedStatus[];
}): boolean {
  if (!input.current) return true;
  if (input.current.id && input.current.id === input.target.id) return false;
  if (isTerminalApplicationStatus(input.current)) return false;
  const currentRank = rankOf(input.ranked, input.current);
  const targetRank = rankOf(input.ranked, input.target);
  if (currentRank == null) return true;
  if (targetRank == null) return currentRank === 0;
  return currentRank < targetRank;
}

export function resolveFurthestStatusFromCompletedSteps(input: {
  steps: readonly WorkflowStatusSyncStep[];
  statuses: readonly WorkflowStatusSyncStatus[];
  lanes: readonly WorkflowStatusSyncLane[];
  workflowId?: string | null;
}): WorkflowStatusSyncStatus | null {
  const ranked = rankApplicationStatuses(input);
  let furthest: WorkflowStatusSyncStatus | null = null;
  let furthestRank = -1;
  const ordered = [...input.steps].sort(
    (a, b) => (a.position ?? 0) - (b.position ?? 0)
  );
  for (const step of ordered) {
    const target = resolveStatusForCompletedWorkflowStep({
      step,
      steps: input.steps,
      statuses: input.statuses,
      lanes: input.lanes,
      workflowId: input.workflowId,
    });
    if (!target) continue;
    const rank = rankOf(ranked, target) ?? 0;
    if (rank >= furthestRank) {
      furthest = target;
      furthestRank = rank;
    }
  }
  return furthest;
}

function asText(value: unknown): string | null {
  const text = String(value ?? "").trim();
  return text || null;
}

function asSettings(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

async function loadSyncContext(
  supabase: SupabaseClient,
  params: { tenantId: string; applicationId: string }
): Promise<{
  application: {
    id: string;
    statusId: string | null;
    status: string | null;
    workflowId: string | null;
    instanceId: string | null;
  };
  current: WorkflowStatusSyncStatus | null;
  steps: WorkflowStatusSyncStep[];
  statuses: WorkflowStatusSyncStatus[];
  lanes: WorkflowStatusSyncLane[];
} | null> {
  const { data: application, error } = await supabase
    .from("job_applications")
    .select("id, status_id, status, workflow_id, applicant_workflow_instance_id")
    .eq("tenant_id", params.tenantId)
    .eq("id", params.applicationId)
    .maybeSingle();
  if (error) throw error;
  if (!application) return null;

  const instanceId = asText(application.applicant_workflow_instance_id);
  const [statuses, lanes, records] = await Promise.all([
    listApplicationStatuses(supabase, params.tenantId, { ensureDefaults: false }),
    listApplicationStatusStageLanes(supabase, params.tenantId),
    instanceId
      ? supabase
          .from("applicant_workflow_step_records")
          .select("title, step_type, status, is_required, phase, position, settings")
          .eq("tenant_id", params.tenantId)
          .eq("workflow_instance_id", instanceId)
          .order("position", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (records.error) throw records.error;

  const mappedStatuses: WorkflowStatusSyncStatus[] = statuses.map((status) => ({
    id: status.id,
    name: status.name,
    systemKey: status.systemKey,
    isActive: status.isActive,
  }));
  const current =
    mappedStatuses.find((status) => status.id === application.status_id) ??
    (application.status_id
      ? null
      : mappedStatuses.find((status) => status.systemKey === "new") ?? null);

  const steps: WorkflowStatusSyncStep[] = ((records.data ?? []) as Array<Record<string, unknown>>).map(
    (row) => {
      const settings = asSettings(row.settings);
      return {
        title: String(row.title ?? ""),
        stepType: String(row.step_type ?? ""),
        stageName: asText(settings.stageName) ?? asText(settings.stage),
        status: String(row.status ?? ""),
        required: row.is_required !== false,
        phase: asText(row.phase),
        position: typeof row.position === "number" ? row.position : null,
      };
    }
  );

  return {
    application: {
      id: String(application.id),
      statusId: asText(application.status_id),
      status: asText(application.status),
      workflowId: asText(application.workflow_id),
      instanceId,
    },
    current: current
      ? current
      : {
          id: asText(application.status_id) ?? "",
          name: asText(application.status) ?? "",
          systemKey: asText(application.status),
        },
    steps,
    statuses: mappedStatuses,
    lanes: lanes.map((lane) => ({
      stageName: lane.stageName,
      statusId: lane.statusId,
      lane: lane.lane,
      sortOrder: lane.sortOrder,
      workflowId: lane.workflowId,
    })),
  };
}

/** Advance the application to the matching Pre-Hire status for completed workflow steps. */
export async function syncApplicationStatusFromWorkflowProgress(
  supabase: SupabaseClient,
  params: {
    tenantId: string;
    applicationId: string | null | undefined;
    actorUserId?: string | null;
    origin?: string | null;
    note?: string | null;
  }
): Promise<{ statusName: string; statusId: string } | null> {
  const applicationId = params.applicationId?.trim();
  if (!applicationId) return null;

  const context = await loadSyncContext(supabase, {
    tenantId: params.tenantId,
    applicationId,
  });
  if (!context) return null;
  if (context.current && isTerminalApplicationStatus(context.current)) return null;

  const target = resolveFurthestStatusFromCompletedSteps({
    steps: context.steps,
    statuses: context.statuses,
    lanes: context.lanes,
    workflowId: context.application.workflowId,
  });
  if (!target) return null;

  const ranked = rankApplicationStatuses({
    statuses: context.statuses,
    lanes: context.lanes,
    workflowId: context.application.workflowId,
  });
  if (
    !shouldAdvanceToWorkflowStatus({
      current: context.current,
      target,
      ranked,
    })
  ) {
    return null;
  }

  const result = await changeApplicationStatus(supabase, {
    tenantId: params.tenantId,
    applicationId,
    statusId: target.id,
    changedByUserId: params.actorUserId ?? null,
    note: params.note?.trim() || `Workflow progress updated status to ${target.name}`,
    origin: params.origin ?? null,
    changeSource: "SYSTEM",
  });
  return result.unchanged
    ? null
    : { statusName: result.application.statusName, statusId: result.application.statusId };
}
