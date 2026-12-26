import { z } from "zod";

export const MATCH_CATEGORIES = [
  "STRONG_MATCH",
  "GOOD_MATCH",
  "POSSIBLE_MATCH",
  "WEAK_MATCH",
  "NOT_A_MATCH",
  "NOT_CURRENTLY_SUBMITTABLE",
  "NEEDS_MORE_INFORMATION",
] as const;

export const RECOMMENDED_ACTIONS = [
  "PRIORITIZE_AND_CALL",
  "CALL_AND_VERIFY",
  "KEEP_AS_POSSIBLE",
  "REDIRECT_TO_OTHER_JOB",
  "STOP_FOR_THIS_JOB",
] as const;

export const READINESS_STATUSES = [
  "READY_TO_SUBMIT",
  "VERIFY_BEFORE_SUBMISSION",
  "NOT_CURRENTLY_SUBMITTABLE",
  "INSUFFICIENT_INFORMATION",
] as const;

export const REQUIREMENT_STATUSES = [
  "CONFIRMED",
  "PARTIAL",
  "NOT_FOUND",
  "CONFLICTING",
  "NOT_APPLICABLE",
] as const;

export const REQUIREMENT_OUTCOMES = [
  "MET",
  "VERIFY",
  "NOT_MET",
  "CONFLICT",
  "NOT_APPLICABLE",
] as const;

export const EVIDENCE_SOURCES = [
  "RESUME",
  "VERIFIED_RECRUITER_INPUT",
  "JOB_DESCRIPTION",
  "STRUCTURED_JOB_FIELD",
  "RECRUITER_NOTE",
  "NONE",
] as const;

export const AI_MATCH_PIPELINE_STATUSES = [
  "READY",
  "ANALYZING",
  "ANALYZED",
  "FAILED",
  "NEEDS_REVIEW",
] as const;

export const PIPELINE_PROGRESS_STEPS = [
  "preparing",
  "analyzing",
  "validating",
  "saving",
  "completed",
  "failed",
] as const;

export const ANALYSIS_MODES = ["analyze", "call_pack", "follow_up", "deep"] as const;
export const ANALYSIS_PROVIDERS = ["grok", "gemini", "claude"] as const;
export const DEFAULT_ANALYSIS_PROVIDER = "grok" as const;
export const QUICK_ROUTES = ["STRONG", "REVIEW", "LOW_MATCH"] as const;
export const QUICK_EVIDENCE_SOURCES = [
  "JOB_BULLET",
  "SUMMARY",
  "SKILLS_LIST",
  "RECRUITER_NOTE",
  "NONE",
] as const;

export type AnalysisMode = (typeof ANALYSIS_MODES)[number];
export type AnalysisProvider = (typeof ANALYSIS_PROVIDERS)[number];
export type QuickRoute = (typeof QUICK_ROUTES)[number];
export type QuickEvidenceSource = (typeof QUICK_EVIDENCE_SOURCES)[number];

export const ANALYSIS_PROVIDER_LABELS: Record<AnalysisProvider, string> = {
  grok: "Grok",
  gemini: "Gemini",
  claude: "Claude",
};

export function isAnalysisProvider(value: unknown): value is AnalysisProvider {
  return value === "grok" || value === "gemini" || value === "claude";
}

/** Coerce missing/unknown values to the default provider (Grok). */
export function parseAnalysisProvider(value: unknown): AnalysisProvider {
  if (value === "gemini") return "gemini";
  if (value === "claude") return "claude";
  if (value === "grok") return "grok";
  return DEFAULT_ANALYSIS_PROVIDER;
}

export function parseAnalysisMode(value: unknown): AnalysisMode {
  if (value === "deep") return "deep";
  if (value === "call_pack") return "call_pack";
  /** @deprecated Prefer call_pack — screening questions now generate at Step 2. */
  if (value === "follow_up") return "follow_up";
  return "analyze";
}

export type MatchCategory = (typeof MATCH_CATEGORIES)[number];
export type RecommendedAction = (typeof RECOMMENDED_ACTIONS)[number];
export type ReadinessStatus = (typeof READINESS_STATUSES)[number];
export type RequirementStatus = (typeof REQUIREMENT_STATUSES)[number];
export type RequirementOutcome = (typeof REQUIREMENT_OUTCOMES)[number];
export type EvidenceSource = (typeof EVIDENCE_SOURCES)[number];
export type AiMatchPipelineStatus = (typeof AI_MATCH_PIPELINE_STATUSES)[number];
export type PipelineProgressStep = (typeof PIPELINE_PROGRESS_STEPS)[number];

const clampedScore = z.coerce.number().min(0).max(100);
const optionalYears = z
  .union([z.number(), z.string(), z.null(), z.undefined()])
  .transform((value) => {
    if (value == null || value === "") return null;
    const n = typeof value === "number" ? value : Number(value);
    return Number.isFinite(n) ? Math.max(0, Math.min(n, 80)) : null;
  });

export const requirementItemSchema = z.object({
  requirement: z.string().trim().min(1).max(2000),
  requirement_type: z.enum(["MANDATORY", "PREFERRED"]),
  status: z.enum(REQUIREMENT_STATUSES),
  requirement_outcome: z.enum(REQUIREMENT_OUTCOMES),
  candidate_evidence: z.string().max(4000).default(""),
  evidence_source: z.enum(EVIDENCE_SOURCES).default("NONE"),
  impact: z.string().max(2000).default(""),
  verification_required: z.boolean().default(false),
  confidence: clampedScore.default(0),
});

export const screeningQuestionSchema = z.object({
  priority: z.coerce.number().int().min(1).max(5),
  question: z.string().trim().min(1).max(1000),
  reason: z.string().max(1000).default(""),
  related_requirement: z.string().max(1000).default(""),
});

/** Lean Analyze-mode requirement row (evidence-only; expanded to RequirementItem after parse). */
export const analyzeRequirementItemSchema = z.object({
  requirement: z.string().trim().min(1).max(2000),
  status: z.enum(REQUIREMENT_STATUSES),
  evidence: z.string().max(4000).default(""),
});

/** Lean Analyze-mode model output. Hydrated into MatchAnalysisResponse after validation. */
export const analyzeMatchResponseSchema = z.object({
  recommended_overall_match_score: clampedScore.default(0),
  match_category: z.enum(MATCH_CATEGORIES),
  recommended_action: z.enum(RECOMMENDED_ACTIONS),
  display_category: z.string().max(200).default(""),
  mandatory_requirements: z.array(analyzeRequirementItemSchema).max(60).default([]),
  preferred_requirements: z.array(analyzeRequirementItemSchema).max(60).default([]),
  strengths: z.array(z.string().max(1000)).max(5).default([]),
  gaps_and_risks: z.array(z.string().max(1000)).max(5).default([]),
  resume_authenticity: z.string().max(2000).default(""),
  screening_questions: z.array(z.string().max(1000)).max(4).default([]),
  items_to_verify: z.array(z.string().max(1000)).max(30).default([]),
  blocking_requirements: z.array(z.string().max(1000)).max(30).default([]),
  hard_knockout: z.boolean().optional().default(false),
  potential_score_after_verification: clampedScore.nullable().optional(),
});

export type AnalyzeMatchResponse = z.infer<typeof analyzeMatchResponseSchema>;

const unitInterval = z.coerce.number().min(0).max(1);

/** Clip string length so LLM overflow never fails Zod `.max()`. */
const clippedString = (max: number) =>
  z.preprocess((value) => {
    if (value == null) return "";
    return String(value).trim().slice(0, max);
  }, z.string().max(max));

/**
 * Slice oversized arrays instead of rejecting the whole Quick Match response.
 * Production: Grok often returns 40+ named_products_in_jobs and fails after repair.
 */
function cappedList<T extends z.ZodTypeAny>(item: T, max: number) {
  return z.preprocess((value) => {
    if (value == null) return [];
    if (!Array.isArray(value)) return [];
    return value.slice(0, max);
  }, z.array(item).max(max));
}

export const quickMatchRequirementSchema = z.object({
  requirement: z.preprocess((value) => {
    const text = String(value ?? "").trim().slice(0, 2000);
    return text;
  }, z.string().trim().min(1).max(2000)),
  status: z.enum(REQUIREMENT_STATUSES),
  evidence: clippedString(4000).default(""),
  evidence_source: z.enum(QUICK_EVIDENCE_SOURCES).optional(),
});

export const quickMatchExtractedResumeSchema = z.object({
  headline: clippedString(500).default(""),
  years_estimated: optionalYears.default(null),
  recent_titles: cappedList(clippedString(200), 20).default([]),
  named_products_in_jobs: cappedList(clippedString(200), 40).default([]),
  education: clippedString(1000).default(""),
});

export const quickMatchCountsSchema = z.object({
  confirmed: z.coerce.number().int().min(0).default(0),
  partial: z.coerce.number().int().min(0).default(0),
  not_found: z.coerce.number().int().min(0).default(0),
  conflicting: z.coerce.number().int().min(0).default(0),
  preferred_confirmed: z.coerce.number().int().min(0).default(0),
  preferred_total: z.coerce.number().int().min(0).default(0),
});

/** Step 1 Quick Match model output. Route fields are recomputed in-app. */
export const quickMatchResponseSchema = z.object({
  step: z.literal("quick_match").optional().default("quick_match"),
  quick_route: z.enum(QUICK_ROUTES).optional(),
  extracted_resume: quickMatchExtractedResumeSchema.default({
    headline: "",
    years_estimated: null,
    recent_titles: [],
    named_products_in_jobs: [],
    education: "",
  }),
  mandatory_requirements: cappedList(quickMatchRequirementSchema, 60).default([]),
  preferred_requirements: cappedList(quickMatchRequirementSchema, 60).default([]),
  counts: quickMatchCountsSchema.optional(),
  mand_met: unitInterval.optional(),
  pref_met: unitInterval.optional(),
  weighted: unitInterval.optional(),
  blocking_requirements: cappedList(clippedString(1000), 30).default([]),
  items_to_verify: cappedList(clippedString(1000), 30).default([]),
});

export type QuickMatchResponse = z.infer<typeof quickMatchResponseSchema>;

export const matchAnalysisResponseSchema = z.object({
  analysis_version: z.string().default("1.0"),
  /** Fingerprint of JD source fields at analysis time; used to detect stale results. */
  job_requirements_fingerprint: z.string().max(128).optional(),
  /** Catalog content hash sent for this run. A later publish makes the saved result stale. */
  prompt_content_hash: z.string().max(128).optional(),
  prompt_variant_key: z.string().max(64).optional(),
  job: z
    .object({
      job_id: z.string().default(""),
      job_title: z.string().default(""),
      msp_or_client: z.string().default(""),
      specialty: z.string().default(""),
      location: z.string().default(""),
    })
    .default({
      job_id: "",
      job_title: "",
      msp_or_client: "",
      specialty: "",
      location: "",
    }),
  candidate_match: z.object({
    recommended_overall_match_score: clampedScore.default(0),
    match_category: z.enum(MATCH_CATEGORIES),
    display_category: z.string().default(""),
    confidence_score: clampedScore.default(0),
    mandatory_requirement_override: z.boolean().default(false),
    recommended_action: z.enum(RECOMMENDED_ACTIONS),
    recruiter_decision_summary: z.string().max(4000).default(""),
  }),
  subscores: z
    .object({
      mandatory_requirements_score: clampedScore.default(0),
      specialty_experience_score: clampedScore.default(0),
      clinical_skills_score: clampedScore.default(0),
      licenses_certifications_score: clampedScore.default(0),
      work_setting_equipment_score: clampedScore.default(0),
      preferred_qualifications_score: clampedScore.default(0),
    })
    .default({
      mandatory_requirements_score: 0,
      specialty_experience_score: 0,
      clinical_skills_score: 0,
      licenses_certifications_score: 0,
      work_setting_equipment_score: 0,
      preferred_qualifications_score: 0,
    }),
  experience_analysis: z
    .object({
      total_professional_experience_years: optionalYears.default(null),
      relevant_specialty_experience_years: optionalYears.default(null),
      recent_relevant_experience_years: optionalYears.default(null),
      travel_experience_confirmed: z.boolean().default(false),
      required_work_setting_experience_confirmed: z.boolean().default(false),
      is_estimated: z.boolean().default(false),
      experience_calculation_notes: z.array(z.string().max(500)).max(20).default([]),
    })
    .default({
      total_professional_experience_years: null,
      relevant_specialty_experience_years: null,
      recent_relevant_experience_years: null,
      travel_experience_confirmed: false,
      required_work_setting_experience_confirmed: false,
      is_estimated: false,
      experience_calculation_notes: [],
    }),
  mandatory_requirements: z.array(requirementItemSchema).max(60).default([]),
  preferred_requirements: z.array(requirementItemSchema).max(60).default([]),
  strengths: z.array(z.string().max(1000)).max(20).default([]),
  gaps_and_risks: z.array(z.string().max(1000)).max(20).default([]),
  screening_questions: z.array(screeningQuestionSchema).max(5).default([]),
  /** Step 3 Follow-Up questions. Kept separate from Step 2 `screening_questions`. */
  follow_up_questions: z.array(screeningQuestionSchema).max(5).optional(),
  /** Step 4 Deep Match questions. Not written back over the Step 2 call pack. */
  deep_screening_questions: z.array(screeningQuestionSchema).max(5).optional(),
  question_sets_stale: z
    .object({
      call_pack: z.boolean().optional(),
      follow_up: z.boolean().optional(),
      deep: z.boolean().optional(),
    })
    .optional(),
  submission_readiness: z
    .object({
      ready_to_submit: z.boolean().default(false),
      readiness_status: z.enum(READINESS_STATUSES),
      items_to_verify_before_submission: z.array(z.string().max(1000)).max(30).default([]),
      documents_or_credentials_needed: z.array(z.string().max(1000)).max(30).default([]),
      blocking_requirements: z.array(z.string().max(1000)).max(30).default([]),
    })
    .default({
      ready_to_submit: false,
      readiness_status: "INSUFFICIENT_INFORMATION",
      items_to_verify_before_submission: [],
      documents_or_credentials_needed: [],
      blocking_requirements: [],
    }),
  alternative_fit: z
    .object({
      redirect_recommended: z.boolean().default(false),
      redirect_reason: z.string().max(2000).default(""),
      possible_job_types: z.array(z.string().max(200)).max(20).default([]),
    })
    .default({
      redirect_recommended: false,
      redirect_reason: "",
      possible_job_types: [],
    }),
  data_quality: z
    .object({
      resume_completeness: z.enum(["HIGH", "MODERATE", "LOW"]).default("MODERATE"),
      job_description_completeness: z.enum(["HIGH", "MODERATE", "LOW"]).default("MODERATE"),
      job_description_conflicts: z.array(z.string().max(500)).max(20).default([]),
      resume_conflicts: z.array(z.string().max(500)).max(20).default([]),
      missing_information: z.array(z.string().max(500)).max(30).default([]),
    })
    .default({
      resume_completeness: "MODERATE",
      job_description_completeness: "MODERATE",
      job_description_conflicts: [],
      resume_conflicts: [],
      missing_information: [],
    }),
  quick_match: z
    .object({
      step: z.literal("quick_match"),
      quick_route: z.enum(QUICK_ROUTES),
      extracted_resume: quickMatchExtractedResumeSchema,
      counts: quickMatchCountsSchema,
      mand_met: unitInterval,
      pref_met: unitInterval,
      weighted: unitInterval,
    })
    .optional(),
});

export type RequirementItem = z.infer<typeof requirementItemSchema>;
export type MatchAnalysisResponse = z.infer<typeof matchAnalysisResponseSchema>;

export const structuredJobRequirementsSchema = z.object({
  mandatoryRequirements: z.array(z.string().max(1000)).max(40).default([]),
  preferredRequirements: z.array(z.string().max(1000)).max(40).default([]),
  requiredLicenses: z.array(z.string().max(200)).max(20).default([]),
  requiredCertifications: z.array(z.string().max(200)).max(20).default([]),
  educationRequirements: z.array(z.string().max(500)).max(10).default([]),
  requiredYearsExperience: z.string().max(100).nullable().optional(),
  specialty: z.string().max(200).nullable().optional(),
  location: z.string().max(300).nullable().optional(),
  /** Hash of JD source fields; cache is ignored when this no longer matches the live job. */
  sourceFingerprint: z.string().max(128).optional(),
  /**
   * Requirements extractor version. Cache rebuilds when this differs even if
   * the JD fingerprint is unchanged. Not used for analysis staleness.
   */
  parserVersion: z.string().max(64).optional(),
});

export type StructuredJobRequirements = z.infer<typeof structuredJobRequirementsSchema>;

export const MATCH_ANALYSIS_ERROR =
  "We couldn’t complete the match analysis right now. Please try again.";

/** Display labels for match categories. */
export const MATCH_CATEGORY_LABELS: Record<MatchCategory, string> = {
  STRONG_MATCH: "Strong Match",
  GOOD_MATCH: "Good Match",
  POSSIBLE_MATCH: "Possible Match",
  WEAK_MATCH: "Weak Match",
  NOT_A_MATCH: "Not a Match",
  NOT_CURRENTLY_SUBMITTABLE: "Not Currently Submittable",
  NEEDS_MORE_INFORMATION: "Needs More Information",
};

export const RECOMMENDED_ACTION_LABELS: Record<RecommendedAction, string> = {
  PRIORITIZE_AND_CALL: "Prioritize & Call",
  CALL_AND_VERIFY: "Call & Verify",
  KEEP_AS_POSSIBLE: "Keep as Possible",
  REDIRECT_TO_OTHER_JOB: "Redirect to Other Job",
  STOP_FOR_THIS_JOB: "Stop for This Job",
};
