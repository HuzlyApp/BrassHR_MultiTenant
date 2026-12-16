import type {
  ProfessionAssessmentProfile,
  SkillAssessmentCatalog,
  SkillAssessmentScoring,
  SkillCategoryDraft,
  SkillQuestionDraft,
  SkillQuestionOption,
  SkillQuestionType,
} from "@/lib/skill-assessment/types";
import {
  DEFAULT_SKILL_ASSESSMENT_CATALOG_FLAGS,
  DEFAULT_SKILL_ASSESSMENT_SCORING,
  SKILL_QUESTION_TYPES,
} from "@/lib/skill-assessment/types";
import {
  createDefaultSkillAssessmentCatalog,
  DEFAULT_CLINICAL_SKILL_CATEGORY_IDS,
} from "@/lib/skill-assessment/defaults";

export const EMPTY_PROFESSION_ASSESSMENT_PROFILE: ProfessionAssessmentProfile = {
  description: null,
  department: null,
  level: null,
  employmentType: null,
  workLocation: null,
};

const QUESTION_TYPE_SET = new Set<string>(SKILL_QUESTION_TYPES);

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNullableString(value: unknown): string | null {
  const text = asString(value).trim();
  return text ? text : null;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function asQuestionType(value: unknown): SkillQuestionType {
  const type = asString(value, "rating");
  return QUESTION_TYPE_SET.has(type) ? (type as SkillQuestionType) : "rating";
}

export function slugifySkillCategoryName(name: string, fallback = "category"): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || fallback;
}

function uniqueSlug(base: string, used: Set<string>): string {
  const slug = slugifySkillCategoryName(base);
  if (!used.has(slug)) {
    used.add(slug);
    return slug;
  }
  let i = 2;
  while (used.has(`${slug}-${i}`)) i += 1;
  const next = `${slug}-${i}`;
  used.add(next);
  return next;
}

function normalizeOption(raw: unknown, index: number): SkillQuestionOption {
  const row = asRecord(raw) ?? {};
  const id = asString(row.id).trim() || crypto.randomUUID();
  const pointsRaw = row.points;
  return {
    id,
    label: asString(row.label, `Option ${index + 1}`).trim() || `Option ${index + 1}`,
    isCorrect: asBoolean(row.isCorrect, false),
    points: pointsRaw == null || pointsRaw === "" ? null : asNumber(pointsRaw, 0),
  };
}

function defaultOptionsForType(type: SkillQuestionType): SkillQuestionOption[] {
  if (type === "yes_no") {
    return [
      { id: "yes", label: "Yes" },
      { id: "no", label: "No" },
    ];
  }
  if (type === "true_false") {
    return [
      { id: "true", label: "True" },
      { id: "false", label: "False" },
    ];
  }
  return [];
}

function normalizeCorrectAnswer(
  type: SkillQuestionType,
  raw: unknown,
  options: SkillQuestionOption[]
): string | string[] | null {
  if (type === "rating") return null;
  if (type === "multiple_select") {
    const ids = Array.isArray(raw)
      ? raw.map((v) => asString(v).trim()).filter(Boolean)
      : options.filter((o) => o.isCorrect).map((o) => o.id);
    return ids;
  }
  if (typeof raw === "string" && raw.trim()) return raw.trim();
  const marked = options.find((o) => o.isCorrect);
  return marked?.id ?? null;
}

function normalizeQuestion(raw: unknown, index: number): SkillQuestionDraft {
  const row = asRecord(raw) ?? {};
  const type = asQuestionType(row.type ?? row.question_type);
  const rawOptions = Array.isArray(row.options) ? row.options : [];
  const options =
    rawOptions.length > 0
      ? rawOptions.map((option, optionIndex) => normalizeOption(option, optionIndex))
      : defaultOptionsForType(type);
  return {
    id: asString(row.id).trim() || crypto.randomUUID(),
    text: asString(row.text ?? row.question_text ?? row.question).trim() || `Question ${index + 1}`,
    description: asNullableString(row.description),
    type,
    required: asBoolean(row.required ?? row.is_required, true),
    sortOrder: asNumber(row.sortOrder ?? row.sort_order ?? row.quiz_number, index + 1),
    points: Math.max(0, asNumber(row.points, 1)),
    options,
    correctAnswer: normalizeCorrectAnswer(type, row.correctAnswer ?? row.correct_answer, options),
  };
}

function normalizeCategory(raw: unknown, index: number, usedSlugs: Set<string>): SkillCategoryDraft {
  const row = asRecord(raw) ?? {};
  const name = asString(row.name ?? row.title).trim() || `Category ${index + 1}`;
  const questionsRaw = Array.isArray(row.questions) ? row.questions : [];
  const professionRaw = row.professionId ?? row.profession_id;
  return {
    id: asString(row.id).trim() || crypto.randomUUID(),
    name,
    description: asNullableString(row.description),
    instructions: asNullableString(row.instructions),
    slug: uniqueSlug(asString(row.slug) || name, usedSlugs),
    sortOrder: asNumber(row.sortOrder ?? row.sort_order ?? row.order_number, index + 1),
    isActive: asBoolean(row.isActive ?? row.is_enabled ?? row.is_active, true),
    professionId: asNullableString(professionRaw),
    questions: questionsRaw
      .map((question, questionIndex) => normalizeQuestion(question, questionIndex))
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((question, questionIndex) => ({ ...question, sortOrder: questionIndex + 1 })),
  };
}

export function validateSkillAssessmentScoring(raw: unknown): string | null {
  const scoring = asRecord(asRecord(raw)?.scoring);
  if (!scoring) return null;
  const points = scoring.pointsPerQuestion;
  const passing = scoring.passingScore;
  if (points !== undefined && (typeof points !== "number" || !Number.isInteger(points) || points < 1 || points > 1000)) {
    return "Points per question must be a whole number from 1 to 1000.";
  }
  if (passing !== undefined && (typeof passing !== "number" || !Number.isInteger(passing) || passing < 0 || passing > 100)) {
    return "Passing score must be a whole number from 0 to 100.";
  }
  return null;
}

function normalizeScoring(raw: unknown): SkillAssessmentScoring {
  const row = asRecord(raw) ?? {};
  return {
    pointsPerQuestion: Math.max(0, asNumber(row.pointsPerQuestion, DEFAULT_SKILL_ASSESSMENT_SCORING.pointsPerQuestion)),
    passingScore: Math.min(100, Math.max(0, asNumber(row.passingScore, DEFAULT_SKILL_ASSESSMENT_SCORING.passingScore))),
    scoreByCategory: asBoolean(row.scoreByCategory, DEFAULT_SKILL_ASSESSMENT_SCORING.scoreByCategory),
    showOverallScore: asBoolean(row.showOverallScore, DEFAULT_SKILL_ASSESSMENT_SCORING.showOverallScore),
    showResultsToApplicant: asBoolean(
      row.showResultsToApplicant,
      DEFAULT_SKILL_ASSESSMENT_SCORING.showResultsToApplicant
    ),
  };
}

function normalizeProfessionProfile(raw: unknown): ProfessionAssessmentProfile {
  const row = asRecord(raw) ?? {};
  return {
    description: asNullableString(row.description),
    department: asNullableString(row.department),
    level: asNullableString(row.level),
    employmentType: asNullableString(row.employmentType ?? row.employment_type),
    workLocation: asNullableString(row.workLocation ?? row.work_location),
  };
}

function normalizeProfessionProfiles(raw: unknown): Record<string, ProfessionAssessmentProfile> {
  const row = asRecord(raw);
  if (!row) return {};
  const out: Record<string, ProfessionAssessmentProfile> = {};
  for (const [key, value] of Object.entries(row)) {
    const id = key.trim();
    if (!id) continue;
    out[id] = normalizeProfessionProfile(value);
  }
  return out;
}

export function getProfessionAssessmentProfile(
  catalog: SkillAssessmentCatalog,
  professionId: string | null | undefined
): ProfessionAssessmentProfile {
  const id = professionId?.trim();
  if (!id) return { ...EMPTY_PROFESSION_ASSESSMENT_PROFILE };
  return catalog.professionProfiles[id] ?? { ...EMPTY_PROFESSION_ASSESSMENT_PROFILE };
}

export function normalizeSkillAssessmentCatalog(raw: unknown): SkillAssessmentCatalog {
  const row = asRecord(raw);
  const fallback = createDefaultSkillAssessmentCatalog();
  if (!row) return fallback;
  const usedSlugs = new Set<string>();
  const categoriesRaw = Array.isArray(row.categories) ? row.categories : fallback.categories;
  return {
    enabled: asBoolean(row.enabled, DEFAULT_SKILL_ASSESSMENT_CATALOG_FLAGS.enabled),
    allowSkip: asBoolean(row.allowSkip, DEFAULT_SKILL_ASSESSMENT_CATALOG_FLAGS.allowSkip),
    scoring: normalizeScoring(row.scoring),
    professionProfiles: normalizeProfessionProfiles(row.professionProfiles ?? row.profession_profiles),
    categories: categoriesRaw
      .map((category, index) => normalizeCategory(category, index, usedSlugs))
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((category, index) => ({ ...category, sortOrder: index + 1 })),
  };
}

export function cloneSkillAssessmentCatalog(catalog: SkillAssessmentCatalog): SkillAssessmentCatalog {
  return normalizeSkillAssessmentCatalog(JSON.parse(JSON.stringify(catalog)) as unknown);
}

export function isPlaceholderSkillCategory(category: SkillCategoryDraft): boolean {
  const name = category.name.trim();
  return name === "New category" && category.questions.length === 0;
}

export function activeSkillCategories(catalog: SkillAssessmentCatalog): SkillCategoryDraft[] {
  return catalog.categories.filter(
    (category) => category.isActive && category.questions.length > 0 && !isPlaceholderSkillCategory(category)
  );
}

/** Drop unsaved placeholder categories before admin publish/save. */
export function scrubPlaceholderSkillCategories(
  catalog: SkillAssessmentCatalog
): SkillAssessmentCatalog {
  return {
    ...catalog,
    categories: catalog.categories.filter((category) => !isPlaceholderSkillCategory(category)),
  };
}

/** Categories for one profession. Shared (null professionId) categories stay on the global Assessment page. */
export function skillCategoriesForProfession(
  catalog: SkillAssessmentCatalog,
  professionId: string | null | undefined
): SkillCategoryDraft[] {
  const id = professionId?.trim();
  if (!id) return catalog.categories;
  return catalog.categories.filter((category) => category.professionId === id);
}

export function findSkillCategoryBySlug(
  catalog: SkillAssessmentCatalog,
  slug: string
): SkillCategoryDraft | null {
  const needle = slug.trim().toLowerCase();
  return activeSkillCategories(catalog).find((category) => category.slug === needle) ?? null;
}

export function stripSkillAssessmentCorrectAnswers(
  catalog: SkillAssessmentCatalog
): SkillAssessmentCatalog {
  const cloned = cloneSkillAssessmentCatalog(catalog);
  for (const category of cloned.categories) {
    for (const question of category.questions) {
      question.correctAnswer = null;
      question.options = question.options.map((option) => ({
        ...option,
        isCorrect: false,
      }));
    }
  }
  return cloned;
}

export function catalogsAreEqual(a: SkillAssessmentCatalog, b: SkillAssessmentCatalog): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function createEmptySkillCategory(
  sortOrder: number,
  professionId: string | null = null
): SkillCategoryDraft {
  return {
    id: crypto.randomUUID(),
    name: "New category",
    description: "",
    instructions: null,
    slug: uniqueSlug(`category-${sortOrder}`, new Set()),
    sortOrder,
    isActive: true,
    professionId,
    questions: [],
  };
}

export function createEmptySkillQuestion(sortOrder: number): SkillQuestionDraft {
  return {
    id: crypto.randomUUID(),
    text: "New question",
    description: null,
    type: "rating",
    required: true,
    sortOrder,
    points: 1,
    options: [],
    correctAnswer: null,
  };
}

export function duplicateSkillQuestion(question: SkillQuestionDraft, sortOrder: number): SkillQuestionDraft {
  const optionIdMap = new Map<string, string>();
  const options = question.options.map((option) => {
    const nextId = crypto.randomUUID();
    optionIdMap.set(option.id, nextId);
    return { ...option, id: nextId };
  });
  let correctAnswer: SkillQuestionDraft["correctAnswer"] = question.correctAnswer;
  if (typeof correctAnswer === "string" && optionIdMap.has(correctAnswer)) {
    correctAnswer = optionIdMap.get(correctAnswer) ?? correctAnswer;
  } else if (Array.isArray(correctAnswer)) {
    correctAnswer = correctAnswer.map((id) => optionIdMap.get(id) ?? id);
  }
  return {
    ...question,
    id: crypto.randomUUID(),
    text: `${question.text} (copy)`,
    sortOrder,
    options,
    correctAnswer,
  };
}

export function reorderItems<T extends { id: string }>(items: T[], fromId: string, toId: string): T[] {
  const from = items.findIndex((item) => item.id === fromId);
  const to = items.findIndex((item) => item.id === toId);
  if (from < 0 || to < 0 || from === to) return items;
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved!);
  return next;
}

/** Applicant lists omit empty drafts and exact duplicate content, retaining distinct tests. */
export function applicantSkillCategories(
  catalog: SkillAssessmentCatalog,
  professionId?: string | null,
  options?: { edition?: "smb" | "staffing" | null }
): SkillCategoryDraft[] {
  const seen = new Set<string>();
  return activeSkillCategories(catalog).filter((category) => {
    if (professionId && category.professionId && category.professionId !== professionId) return false;
    // BUG-553: SMB never shows the built-in clinical seed categories unless an admin linked one
    // to a profession. Otherwise every SMB job (e.g. Cashier) got nursing questions.
    if (
      options?.edition === "smb" &&
      !category.professionId &&
      DEFAULT_CLINICAL_SKILL_CATEGORY_IDS.has(category.id)
    ) {
      return false;
    }
    const key = JSON.stringify([category.professionId, category.name.trim().toLowerCase(), category.description, category.instructions, category.questions.map((question) => [
      question.text.trim(), question.description, question.type, question.required, question.points, question.correctAnswer,
      question.options.map((option) => [option.label.trim(), option.points, option.isCorrect]),
    ])]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
