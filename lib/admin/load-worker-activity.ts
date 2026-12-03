import type { SupabaseClient } from "@supabase/supabase-js";

type ActivityRow = { id: string; action: string; entity_type: string; entity_id: string | null; details: Record<string, unknown>; created_at: string };

/** Keep one Note Created row per note_id (modern + legacy tables, or worker + job_application merges). */
export function dedupeNoteCreatedActivityRows<
  T extends {
    action?: string | null;
    details?: Record<string, unknown> | null;
    metadata?: Record<string, unknown> | null;
  },
>(rows: T[]): T[] {
  const seenNotes = new Set<string>();
  return rows.filter((row) => {
    const details = (row.details ?? row.metadata ?? {}) as Record<string, unknown>;
    const noteId = details.note_id;
    if (row.action !== "note.created" || typeof noteId !== "string") return true;
    if (seenNotes.has(noteId)) return false;
    seenNotes.add(noteId);
    return true;
  });
}

export function activityNoteSnippet(
  details: Record<string, unknown> | null | undefined
): string | null {
  const snippet = details?.snippet;
  if (typeof snippet !== "string") return null;
  const trimmed = snippet.trim();
  return trimmed || null;
}

/** Read both audit schemas: the writer prefers activity_log and only falls back to activity_logs. */
export async function loadWorkerActivity(db: SupabaseClient, tenantId: string, workerId: string) {
  const [modern, legacy] = await Promise.all([
    db.from("activity_log").select("id, action, entity_type, entity_id, metadata, created_at")
      .eq("tenant_id", tenantId).or(`entity_id.eq.${workerId},metadata->>worker_id.eq.${workerId}`)
      .order("created_at", { ascending: false }).limit(50),
    db.from("activity_logs").select("id, action, entity_type, entity_id, details, created_at")
      .eq("tenant_id", tenantId).or(`entity_id.eq.${workerId},details->>worker_id.eq.${workerId}`)
      .order("created_at", { ascending: false }).limit(50),
  ]);
  const data: ActivityRow[] = [
    ...(modern.data ?? []).map(row => ({ ...row, details: row.metadata ?? {} })),
    ...(legacy.data ?? []),
  ];
  data.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const unique = dedupeNoteCreatedActivityRows(data);
  return { data: unique.slice(0, 50), error: modern.error && legacy.error ? modern.error : null };
}
