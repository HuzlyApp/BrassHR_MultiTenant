export type EmploymentWorkerTab = "new" | "all" | "w2" | "1099";

/** Workers list vs Managers list bucket on public.workers.directory_role */
export type EmploymentDirectoryRole = "worker" | "manager";

export type EmploymentWorkerRecord = {
  id: string;
  candidate_id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  job_role: string | null;
  job_id?: string | null;
  location: string | null;
  status: string | null;
  worker_type: string | null;
  employment_classification: string | null;
  created_at: string | null;
  converted_at: string | null;
  profile_photo_url?: string | null;
  source_job_application_id?: string | null;
  documents_count?: number;
  application_snapshot?: Record<string, unknown> | null;
  assignment_start_date?: string | null;
  assignment_end_date?: string | null;
  pay_rate?: string | null;
  client?: string | null;
  experience?: string | null;
  manager?: string | null;
  facilities?: string[] | null;
  bill_rate?: string | null;
  department?: string | null;
  specialty?: string | null;
  profession?: string | null;
  shift_type?: string | null;
  shift_details?: string | null;
  hours_per_week?: string | null;
  overtime_rate?: string | null;
  hired_date?: string | null;
  directory_role?: EmploymentDirectoryRole | null;
};

export function parseEmploymentDirectoryRole(
  value: string | null | undefined
): EmploymentDirectoryRole {
  return (value ?? "").trim().toLowerCase() === "manager" ? "manager" : "worker";
}

export function parseEmploymentWorkerTab(value: string | null | undefined): EmploymentWorkerTab {
  const tab = (value ?? "").trim().toLowerCase();
  if (tab === "new" || tab === "w2" || tab === "1099") return tab;
  return "all";
}

export function employmentWorkerTabLabel(tab: EmploymentWorkerTab): string {
  switch (tab) {
    case "new":
      return "New workers";
    case "w2":
      return "W-2 workers";
    case "1099":
      return "1099 workers";
    default:
      return "workers";
  }
}

export function formatEmploymentWorkerLocation(
  location: string | null | undefined,
  city?: string | null,
  state?: string | null
): string | null {
  const fromColumn = location?.trim();
  if (fromColumn) return fromColumn;
  const combined = [city?.trim(), state?.trim()].filter(Boolean).join(", ");
  return combined || null;
}

export function buildEmploymentWorkerLocationFromCandidate(candidate: {
  city?: string | null;
  state?: string | null;
}): string | null {
  return formatEmploymentWorkerLocation(null, candidate.city, candidate.state);
}

export function employmentWorkerStatusLabel(status: string | null | undefined): string {
  const raw = status?.trim().toLowerCase() || "new";
  return raw === "new" || raw === "onboarding" ? "Onboarding" : raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** True when an employment worker has no source application to carry a W2/1099 workflow. */
export function employmentWorkerMissingOnboardingWorkflow(worker: {
  source_job_application_id?: string | null;
}): boolean {
  return !String(worker.source_job_application_id ?? "").trim();
}

export const EMPLOYMENT_WORKER_ONBOARDING_GATE_MESSAGE =
  "Onboarding gate: no W2 or 1099 onboarding workflow is assigned. Assign a matching Pre-Hire and Post-Hire workflow before activating this worker.";

export function employmentWorkerClientName(input: { organization?: string | null; mspClient?: string | null; snapshotClient?: string | null }): string {
  return input.organization?.trim() || input.mspClient?.trim() || input.snapshotClient?.trim() || "—";
}

/** Parse a years-of-experience value from profile, snapshot, or resume/CV AI output. */
export function parseExperienceYearsNumber(value: unknown): number | null {
  if (value == null || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return null;
    return Math.round(value);
  }
  if (typeof value === "string") {
    const text = value.trim();
    if (!text || text === "—" || text === "-") return null;
    const direct = Number(text);
    if (Number.isFinite(direct) && direct >= 0) return Math.round(direct);
    const match = text.match(/(\d+(?:\.\d+)?)/);
    if (!match) return null;
    const nested = Number(match[1]);
    if (!Number.isFinite(nested) || nested < 0) return null;
    return Math.round(nested);
  }
  return null;
}

function experienceYearsFromAiAnalysis(aiAnalysis: unknown): number | null {
  const analysis =
    aiAnalysis && typeof aiAnalysis === "object"
      ? (aiAnalysis as Record<string, unknown>).experience_analysis
      : null;
  const analysisRecord =
    analysis && typeof analysis === "object" ? (analysis as Record<string, unknown>) : null;
  return (
    parseExperienceYearsNumber(analysisRecord?.total_professional_experience_years) ??
    parseExperienceYearsNumber(analysisRecord?.relevant_specialty_experience_years) ??
    parseExperienceYearsNumber(analysisRecord?.recent_relevant_experience_years)
  );
}

/**
 * Prefer recruiter/admin profile years, then snapshot, then resume/CV AI analysis.
 * Used by candidate profile + workers directory.
 */
export function resolveExperienceYearsNumber(input: {
  profileYears?: unknown;
  snapshot?: Record<string, unknown> | null;
  aiAnalysis?: unknown;
}): number | null {
  const fromProfile = parseExperienceYearsNumber(input.profileYears);
  if (fromProfile != null) return fromProfile;

  const snapshot = input.snapshot ?? {};
  const fromSnapshotYears = parseExperienceYearsNumber(snapshot.experience_years);
  if (fromSnapshotYears != null) return fromSnapshotYears;
  const fromSnapshotText = parseExperienceYearsNumber(snapshot.experience);
  if (fromSnapshotText != null) return fromSnapshotText;

  return experienceYearsFromAiAnalysis(input.aiAnalysis);
}

/** Figma workers list subtitle: "4 yrs experience". */
export function formatEmploymentWorkerExperienceLabel(years: unknown): string | null {
  if (typeof years === "string") {
    const text = years.trim();
    if (text && text !== "—" && text !== "-" && /\byrs?\b.*\bexperience\b/i.test(text)) {
      return text;
    }
  }
  const numeric = parseExperienceYearsNumber(years);
  if (numeric == null) return null;
  return `${numeric} yrs experience`;
}

/** Prefer profile years, then snapshot, then resume/CV AI experience analysis. */
export function resolveEmploymentWorkerExperienceLabel(input: {
  profileYears?: unknown;
  snapshot?: Record<string, unknown> | null;
  aiAnalysis?: unknown;
}): string | null {
  return formatEmploymentWorkerExperienceLabel(resolveExperienceYearsNumber(input));
}
