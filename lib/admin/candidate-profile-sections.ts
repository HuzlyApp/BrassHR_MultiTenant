import {
  formatWorkerProfileEducationSummary,
  workerProfileEducationTitle,
  type WorkerProfileEducationItem,
} from "@/lib/admin/worker-profile-education";

export type CandidateProfileSectionId = "education" | "experience" | "skills" | "facilities";

export const PROFILE_YEARS_EXPERIENCE_ANCHOR_ID = "profile-years-experience";

export const PROFILE_FIELD_OPEN_EDIT_EVENT = "profile-field-open-edit";

export function scrollToProfileField(anchorId: string, openEdit = false) {
  if (typeof window === "undefined") return;
  window.requestAnimationFrame(() => {
    document.getElementById(anchorId)?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (openEdit) {
      window.dispatchEvent(
        new CustomEvent(PROFILE_FIELD_OPEN_EDIT_EVENT, { detail: { id: anchorId } })
      );
    }
  });
}

export function candidateProfileSectionHref(
  section: CandidateProfileSectionId,
  applicantId: string,
  isWorkerRoute = false
): string {
  const base = isWorkerRoute ? "/admin_recruiter/workers" : "/admin_recruiter/new";

  switch (section) {
    case "education":
      return isWorkerRoute
        ? `${base}/${applicantId}/profile/resume`
        : `${base}/profile/resume/${applicantId}`;
    case "experience":
      return isWorkerRoute
        ? `${base}/${applicantId}/profile#${PROFILE_YEARS_EXPERIENCE_ANCHOR_ID}`
        : `${base}/profile/${applicantId}#${PROFILE_YEARS_EXPERIENCE_ANCHOR_ID}`;
    case "skills":
      return isWorkerRoute
        ? `${base}/${applicantId}/skill-assessments`
        : `${base}/skill-assessments/${applicantId}`;
    case "facilities":
      return isWorkerRoute
        ? `${base}/${applicantId}/facility-assignments`
        : `${base}/facility-assignments/${applicantId}`;
  }
}

export type ProfileEducationLine = {
  label: string;
  value: string;
  href?: string;
};

export function buildProfileEducationLines(input: {
  education?: {
    items?: Array<Partial<WorkerProfileEducationItem> | Record<string, unknown>>;
  } | null;
}): ProfileEducationLine[] {
  const items = Array.isArray(input.education?.items) ? input.education.items : [];
  const lines: ProfileEducationLine[] = [];

  for (const [index, raw] of items.entries()) {
    if (!raw || typeof raw !== "object") continue;
    const item: WorkerProfileEducationItem = {
      title:
        typeof raw.title === "string" && raw.title.trim() ? raw.title.trim() : null,
      institution: typeof raw.institution === "string" ? raw.institution.trim() : "",
      degree: typeof raw.degree === "string" ? raw.degree.trim() : "",
      field: typeof raw.field === "string" && raw.field.trim() ? raw.field.trim() : null,
      start_date:
        typeof raw.start_date === "string" && raw.start_date.trim()
          ? raw.start_date.trim()
          : null,
      end_date:
        typeof raw.end_date === "string" && raw.end_date.trim() ? raw.end_date.trim() : null,
      gpa: typeof raw.gpa === "string" && raw.gpa.trim() ? raw.gpa.trim() : null,
    };
    const label = workerProfileEducationTitle(item, `Education ${index + 1}`);
    // When the label is the degree (or equals it), don't repeat degree in the value line.
    const omitDegree =
      !item.title?.trim() ||
      item.title.trim().toLowerCase() === item.degree.trim().toLowerCase();
    const summary = formatWorkerProfileEducationSummary(item, { omitDegree });
    if (!label && !summary) continue;
    lines.push({
      label: label || `Education ${index + 1}`,
      value: summary || "—",
    });
  }

  return lines;
}
