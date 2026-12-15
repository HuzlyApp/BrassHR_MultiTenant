import { normalizeSkillAssessmentCatalog } from "./catalog";
import type { SkillAssessmentCatalog } from "./types";

/** Keep initial quiz and completion navigation on the same job-scoped catalog. */
export async function loadApplicantQuizCatalog(tenantSlug: string | null, search: string): Promise<{catalog: SkillAssessmentCatalog; enabled?: boolean}> {
  const query = new URLSearchParams();
  if (tenantSlug) query.set("slug", tenantSlug);
  const jobToken = new URLSearchParams(search).get("job_token");
  if (jobToken) query.set("job_token", jobToken);
  const response = await fetch("/api/onboarding/skill-assessment-catalog?" + query.toString(), { cache: "no-store" });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.catalog) throw new Error(payload?.error || "Failed to load assessment");
  return { catalog: normalizeSkillAssessmentCatalog(payload.catalog), enabled: payload.enabled };
}
