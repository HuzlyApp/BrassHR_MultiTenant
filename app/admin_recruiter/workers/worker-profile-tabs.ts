export type WorkerFigmaProfileTabId =
  | "profile"
  | "work_history"
  | "files"
  | "skill_assessment"
  | "licenses"
  | "hire"
  | "activity";

export const WORKER_FIGMA_PROFILE_TABS: Array<{
  id: WorkerFigmaProfileTabId;
  label: string;
}> = [
  { id: "profile", label: "Profile" },
  { id: "work_history", label: "Work History" },
  { id: "files", label: "Files" },
  { id: "skill_assessment", label: "Skill Assessment" },
  { id: "licenses", label: "License/Certifications" },
  { id: "hire", label: "Post/Pre Hire" },
  { id: "activity", label: "Activity" },
];

export function isWorkerFigmaProfileTabId(value: string): value is WorkerFigmaProfileTabId {
  return WORKER_FIGMA_PROFILE_TABS.some((tab) => tab.id === value);
}

/** In-page tabs stay on the workers profile (including Activity). */
export function workerFigmaProfileTabHref(workerId: string, tab: WorkerFigmaProfileTabId): string {
  const id = encodeURIComponent(workerId);
  switch (tab) {
    case "profile":
      return `/admin_recruiter/workers/${id}/profile`;
    case "work_history":
      return `/admin_recruiter/workers/${id}/profile?tab=work_history`;
    case "files":
      return `/admin_recruiter/workers/${id}/profile?tab=files`;
    case "skill_assessment":
      return `/admin_recruiter/workers/${id}/profile?tab=skill_assessment`;
    case "licenses":
      return `/admin_recruiter/workers/${id}/profile?tab=licenses`;
    case "hire":
      return `/admin_recruiter/workers/${id}/profile?tab=hire`;
    case "activity":
      return `/admin_recruiter/workers/${id}/profile?tab=activity`;
  }
}

/** @deprecated Tab is always shown on worker profile; kept for older call sites. */
export function workerProfileHasSkillAssessmentStep(_args?: {
  skillAssessmentTotal?: number | null;
  onboardingSteps?: Array<{ id?: string; label?: string; step_key?: string; step_type?: string }>;
}): boolean {
  return true;
}
