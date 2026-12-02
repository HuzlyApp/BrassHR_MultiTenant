import type { SupabaseClient } from "@supabase/supabase-js";
import { ResumeSchema } from "@/lib/schema";
import { sanitizePostgresJson } from "@/lib/resume/sanitize-postgres-text";

export type WorkerProfileEducationItem = {
  /** Display title on the profile card (falls back to degree when empty). */
  title: string | null;
  institution: string;
  degree: string;
  field: string | null;
  start_date: string | null;
  end_date: string | null;
  gpa: string | null;
};

function asTrimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asNullableTrimmed(value: unknown): string | null {
  const trimmed = asTrimmed(value);
  return trimmed ? trimmed : null;
}

export function normalizeWorkerProfileEducationItems(
  raw: unknown
): WorkerProfileEducationItem[] {
  if (!Array.isArray(raw)) return [];

  return raw.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    const institution = asTrimmed(record.institution);
    const degree = asTrimmed(record.degree);
    if (!institution || !degree) return [];
    const parsed = ResumeSchema.shape.education.safeParse([
      {
        institution,
        degree,
        field: asNullableTrimmed(record.field),
        start_date: asNullableTrimmed(record.start_date),
        end_date: asNullableTrimmed(record.end_date),
        gpa: asNullableTrimmed(record.gpa),
      },
    ]);
    if (!parsed.success || !parsed.data[0]) return [];
    return [
      {
        ...parsed.data[0],
        title: asNullableTrimmed(record.title),
      },
    ];
  });
}

/** Profile-card label: custom title, else degree. */
export function workerProfileEducationTitle(
  item: Pick<WorkerProfileEducationItem, "title" | "degree">,
  fallback = "Education"
): string {
  return item.title?.trim() || item.degree.trim() || fallback;
}

export function formatWorkerProfileEducationSummary(
  item: WorkerProfileEducationItem,
  options?: { omitDegree?: boolean }
): string {
  const parts = [
    options?.omitDegree ? null : item.degree,
    item.field,
    item.institution,
    item.end_date,
    item.gpa ? `GPA ${item.gpa}` : null,
  ];
  return parts
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean)
    .join(" · ");
}

type LatestResumeRow = {
  id: string;
  parsed_json: unknown;
};

async function loadLatestWorkerResumeRow(
  supabase: SupabaseClient,
  workerId: string,
  options?: { jobApplicationId?: string | null }
): Promise<LatestResumeRow | null> {
  const jobApplicationId = options?.jobApplicationId?.trim() || null;

  async function latestForScope(applicationId: string | null) {
    let query = supabase
      .from("worker_resumes")
      .select("id, parsed_json")
      .eq("worker_id", workerId)
      .is("deleted_at", null)
      .order("uploaded_at", { ascending: false })
      .limit(1);

    if (applicationId) {
      query = query.eq("job_application_id", applicationId);
    }

    const { data, error } = await query.maybeSingle();
    if (error) throw error;
    if (!data?.id) return null;
    return {
      id: String(data.id),
      parsed_json: data.parsed_json,
    };
  }

  if (jobApplicationId) {
    const scoped = await latestForScope(jobApplicationId);
    if (scoped) return scoped;
  }

  return latestForScope(null);
}

export async function loadWorkerProfileEducation(
  supabase: SupabaseClient,
  workerId: string,
  options?: { jobApplicationId?: string | null }
): Promise<{
  resumeId: string | null;
  items: WorkerProfileEducationItem[];
}> {
  const latest = await loadLatestWorkerResumeRow(supabase, workerId, options);
  if (!latest) return { resumeId: null, items: [] };

  const parsed =
    latest.parsed_json &&
    typeof latest.parsed_json === "object" &&
    !Array.isArray(latest.parsed_json)
      ? (latest.parsed_json as Record<string, unknown>)
      : {};

  return {
    resumeId: latest.id,
    items: normalizeWorkerProfileEducationItems(parsed.education),
  };
}

export async function saveWorkerProfileEducation(
  supabase: SupabaseClient,
  workerId: string,
  items: WorkerProfileEducationItem[],
  options?: { jobApplicationId?: string | null }
): Promise<{
  resumeId: string;
  items: WorkerProfileEducationItem[];
}> {
  const normalized = normalizeWorkerProfileEducationItems(items);
  const latest = await loadLatestWorkerResumeRow(supabase, workerId, options);

  if (!latest) {
    throw new Error(
      "Upload a resume before updating education, or add education after a resume is on file."
    );
  }

  const existing =
    latest.parsed_json &&
    typeof latest.parsed_json === "object" &&
    !Array.isArray(latest.parsed_json)
      ? ({ ...(latest.parsed_json as Record<string, unknown>) } as Record<string, unknown>)
      : {};

  const nextParsed = sanitizePostgresJson({
    ...existing,
    education: normalized,
  }) as Record<string, unknown>;

  const { error } = await supabase
    .from("worker_resumes")
    .update({
      parsed_json: nextParsed,
      parsed_at: new Date().toISOString(),
    })
    .eq("id", latest.id)
    .eq("worker_id", workerId);

  if (error) throw error;

  return { resumeId: latest.id, items: normalized };
}
