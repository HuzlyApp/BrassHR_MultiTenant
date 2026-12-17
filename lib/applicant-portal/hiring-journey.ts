import type { CandidateWorkflowPhaseView } from "@/lib/onboarding/candidate-workflow-phase-view";
import { mapAssignedStepsToDynamicProgress } from "@/lib/onboarding/map-dynamic-admin-progress";
import { displayStatusLabel, isCompleteDisplayStatus } from "@/lib/onboarding/assigned-workflow-steps";
import { isWorkerVisibleStep } from "@/lib/onboarding/workflow-settings";
import { routeForApplicantStep } from "@/lib/onboarding/resolve-applicant-step-route";
import type { OnboardingStepType, TenantOnboardingStep } from "@/lib/onboarding/types";

/** Explicit candidate payload: never serialize staff notes, settings, or document evidence. */
export function candidateHiringJourney(view: CandidateWorkflowPhaseView, context: {
  applicationId: string; applicantId: string; jobToken: string | null; tenant: string | null; frozen: boolean;
}) {
  const blocks = [view.preHire, ...(view.postHireUnlocked && view.postHire ? [view.postHire] : [])];
  const steps = blocks.flatMap((block) => block.steps).flatMap((step) => {
    const configured: TenantOnboardingStep = {
      id: step.tenantStepId ?? step.id,
      title: step.title,
      description: null,
      sort_order: 0,
      is_enabled: true,
      step_key: step.stepKey,
      step_type: step.onboardingType as OnboardingStepType,
      is_required: step.required,
      metadata: { workflow_step_id: step.stepType, workflow_settings: step.settings ?? {} },
    };
    if (!step.candidateOwned || !isWorkerVisibleStep(configured)) return [];
    const complete = isCompleteDisplayStatus(step.displayStatus);
    const waiting = ["submitted", "under_review", "blocked"].includes(step.displayStatus);
    const url = new URL(routeForApplicantStep(configured, context.tenant), "http://localhost");
    url.searchParams.set("applicationId", context.applicationId);
    // The URL must never inherit another application's stored job token.
    url.searchParams.delete("job_token");
    if (context.jobToken) url.searchParams.set("job_token", context.jobToken);
    return [{
      id: step.id, title: step.title, phase: step.phase, required: step.required,
      status: step.displayStatus, statusLabel: displayStatusLabel(step.displayStatus), complete,
      href: !context.frozen && !step.unmatched && !waiting && !complete
        ? `${url.pathname}${url.search}` : null,
    }];
  });
  return {
    workflowProgress: (() => {
      const progress = mapAssignedStepsToDynamicProgress([
        ...view.preHire.steps,
        // Match Profile/admin totals, including assigned post-hire steps that are still locked.
        ...(view.postHire?.steps ?? []),
      ]);
      return { complete: progress.completedSteps, total: progress.totalSteps, percent: progress.completionPercent };
    })(),
    applicantId: context.applicantId,
    workflowName: view.currentWorkflowName,
    postHireLocked: view.workflowHasPostHireSteps && !view.postHireUnlocked,
    frozen: context.frozen,
    steps,
  };
}

export type CandidateHiringJourney = ReturnType<typeof candidateHiringJourney>;
