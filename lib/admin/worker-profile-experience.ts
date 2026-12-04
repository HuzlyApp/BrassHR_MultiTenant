import type { SupabaseClient } from "@supabase/supabase-js";
import { ResumeSchema } from "@/lib/schema";
import { sanitizePostgresJson } from "@/lib/resume/sanitize-postgres-text";

export type WorkerProfileExperienceItem = {
  company: string;
  position: string;
  start_date: string | null;
  end_date: string | null;
  location: string | null;
  description: string | null;
  achievements?: string[];
};

function asTrimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asNullableTrimmed(value: unknown): string | null {
  const trimmed = asTrimmed(value);
  return trimmed ? trimmed : null;
}

export function normalizeWorkerProfileExperienceItems(
  raw: unknown
): WorkerProfileExperienceItem[] {
  if (!Array.isArray(raw)) return [];

  return raw.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    const company = asTrimmed(record.company);
    const position = asTrimmed(record.position);
    if (!company && !position) return [];
    const achievements = Array.isArray(record.achievements)
      ? record.achievements
          .map((entry) => asTrimmed(entry))
          .filter(Boolean)
      : undefined;
    const parsed = ResumeSchema.shape.experience.safeParse([
      {
        company: company || position || "Experience",
        position: position || company || "Role",
        start_date: asNullableTrimmed(record.start_date),
        end_date: asNullableTrimmed(record.end_date),
        location: asNullableTrimmed(record.location),
        description: asNullableTrimmed(record.description),
        ...(achievements?.length ? { achievements } : {}),
      },
    ]);
    if (!parsed.success || !parsed.data[0]) return [];
    return [parsed.data[0]];
  });
}

export function workerProfileExperienceTitle(
  item: Pick<WorkerProfileExperienceItem, "position" | "company">,
  fallback = "Experience"
): string {
  return item.position?.trim() || item.company?.trim() || fallback;
}

export function experienceDescriptionBullets(
  item: Pick<WorkerProfileExperienceItem, "description" | "achievements">
): string[] {
  const fromAchievements = Array.isArray(item.achievements)
    ? item.achievements.map((entry) => entry.trim()).filter(Boolean)
    : [];
  if (fromAchievements.length) return fromAchievements;

  const text = item.description?.trim() || "";
  if (!text) return [];

  return text
    .split(/\r?\n|(?:^|\s)[•\-–—]\s+/)
    .map((line) => line.replace(/^[•\-–—]\s*/, "").trim())
    .filter(Boolean);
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

export async function loadWorkerProfileExperience(
  supabase: SupabaseClient,
  workerId: string,
  options?: { jobApplicationId?: string | null }
): Promise<{
  resumeId: string | null;
  items: WorkerProfileExperienceItem[];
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
    items: normalizeWorkerProfileExperienceItems(parsed.experience),
  };
}

export async function saveWorkerProfileExperience(
  supabase: SupabaseClient,
  workerId: string,
  items: WorkerProfileExperienceItem[],
  options?: { jobApplicationId?: string | null }
): Promise<{
  resumeId: string;
  items: WorkerProfileExperienceItem[];
}> {
  const normalized = normalizeWorkerProfileExperienceItems(items);
  const latest = await loadLatestWorkerResumeRow(supabase, workerId, options);

  if (!latest) {
    throw new Error(
      "Upload a resume before updating experience, or add experience after a resume is on file."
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
    experience: normalized,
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
