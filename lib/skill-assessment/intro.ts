import type { SupabaseClient } from "@supabase/supabase-js";
import { getProfessionAssessmentProfile } from "@/lib/skill-assessment/catalog";
import type { SkillAssessmentCatalog } from "@/lib/skill-assessment/types";
import { embeddedRelationName, matchProfessionIdByName } from "@/lib/jobs/profession-text";
import { isUuid } from "@/lib/validation/uuid";

const GENERIC_INTRO =
  "Please use the scale below to describe your experience in each area listed below.";

export function skillAssessmentIntroText(input: {
  professionName?: string | null;
  specialtyName?: string | null;
  customDescription?: string | null;
}): string {
  const custom = input.customDescription?.trim();
  if (custom) return custom;

  const profession = input.professionName?.trim() || "";
  const specialty = input.specialtyName?.trim() || "";
  const focus =
    profession && specialty && specialty.toLowerCase() !== profession.toLowerCase()
      ? `${profession} (${specialty})`
      : profession || specialty;

  if (!focus) return GENERIC_INTRO;
  return `This checklist is a general guideline for the level of your skills in ${focus}. Please use the scale below to describe your experience in each area listed below.`;
}

export function skillAssessmentIntroFromCatalog(
  catalog: SkillAssessmentCatalog,
  input: {
    professionName?: string | null;
    specialtyName?: string | null;
    professionIds?: Array<string | null | undefined>;
  }
): string {
  const custom =
    (input.professionIds ?? [])
      .map((id) => getProfessionAssessmentProfile(catalog, id).description?.trim() || "")
      .find(Boolean) || null;
  return skillAssessmentIntroText({
    professionName: input.professionName,
    specialtyName: input.specialtyName,
    customDescription: custom,
  });
}

function asText(value: unknown): string | null {
  const text = String(value ?? "").trim();
  return text || null;
}

/** Intro for the applicant's job. A saved profession description wins; otherwise the profession name is used. */
export async function loadSkillAssessmentIntro(
  supabase: SupabaseClient,
  tenantId: string,
  catalog: SkillAssessmentCatalog,
  params: { jobToken?: string | null; applicationId?: string | null }
): Promise<string> {
  const applicationId = params.applicationId?.trim() || "";
  const jobToken = params.jobToken?.trim() || "";
  let jobId: string | null = null;

  if (applicationId && isUuid(applicationId)) {
    const application = await supabase
      .from("job_applications")
      .select("job_requisition_id")
      .eq("tenant_id", tenantId)
      .eq("id", applicationId)
      .maybeSingle();
    if (!application.error) jobId = asText(application.data?.job_requisition_id);
  }

  if (!jobId && !jobToken) return skillAssessmentIntroText({});

  const select =
    "profession_id, specialty_id, profession, specialty, professions(name), specialties(name)";
  let jobQuery = supabase.from("job_requisitions").select(select).eq("tenant_id", tenantId);
  jobQuery = jobId ? jobQuery.eq("id", jobId) : jobQuery.eq("public_job_token", jobToken);
  let job = await jobQuery.maybeSingle();
  if (job.error) {
    let plain = supabase
      .from("job_requisitions")
      .select("profession_id, specialty_id, profession, specialty")
      .eq("tenant_id", tenantId);
    plain = jobId ? plain.eq("id", jobId) : plain.eq("public_job_token", jobToken);
    job = await plain.maybeSingle();
  }
  if (job.error || !job.data) return skillAssessmentIntroText({});

  const row = job.data as Record<string, unknown>;
  const professionName = embeddedRelationName(row.professions) || asText(row.profession);
  const specialtyName = embeddedRelationName(row.specialties) || asText(row.specialty);
  const professionIds = [asText(row.profession_id)];

  if (professionName) {
    const tenantProfessions = await supabase
      .from("tenant_professions")
      .select("id, name")
      .eq("tenant_id", tenantId)
      .eq("is_active", true);
    if (!tenantProfessions.error) {
      const matchId = matchProfessionIdByName(
        (tenantProfessions.data ?? []) as Array<{ id: string; name: string }>,
        professionName
      );
      if (matchId) professionIds.push(matchId);
    }
  }

  return skillAssessmentIntroFromCatalog(catalog, {
    professionName,
    specialtyName,
    professionIds,
  });
}
