import type { SupabaseClient } from "@supabase/supabase-js";

type ActivityRow = {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  actor_user_id?: string | null;
  user_id?: string | null;
  details: Record<string, unknown>;
  created_at: string;
};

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
function formatActorName(user: {
  first_name?: unknown;
  last_name?: unknown;
  email?: unknown;
}): string | null {
  const name = [String(user.first_name ?? "").trim(), String(user.last_name ?? "").trim()]
    .filter(Boolean)
    .join(" ");
  if (name) return name;
  const email = String(user.email ?? "").trim();
  return email || null;
}

export async function resolveActivityActorNames<T extends Record<string, unknown>>(
  db: SupabaseClient,
  rows: T[],
  tenantId: string
): Promise<Array<T & { actor_name?: string | null }>> {
  const actorIds = Array.from(
    new Set(
      rows
        .map((row) => String(row.actor_user_id ?? row.user_id ?? "").trim())
        .filter(Boolean)
    )
  );
  if (actorIds.length === 0) return rows;
  const { data: users } = await db
    .from("users")
    .select("id, first_name, last_name, email")
    .eq("tenant_id", tenantId)
    .in("id", actorIds);
  const byId = new Map<string, string>();
  for (const user of (users ?? []) as Array<{
    id?: unknown;
    first_name?: unknown;
    last_name?: unknown;
    email?: unknown;
  }>) {
    const id = String(user.id ?? "").trim();
    const label = formatActorName(user);
    if (id && label) byId.set(id, label);
  }
  return rows.map((row) => {
    const actorId = String(row.actor_user_id ?? row.user_id ?? "").trim();
    return {
      ...row,
      actor_name: actorId ? byId.get(actorId) ?? null : null,
    };
  });
}

export async function loadWorkerActivity(db: SupabaseClient, tenantId: string, workerId: string) {
  const [modern, legacy] = await Promise.all([
    db.from("activity_log").select("id, action, entity_type, entity_id, actor_user_id, metadata, created_at")
      .eq("tenant_id", tenantId).or(`entity_id.eq.${workerId},metadata->>worker_id.eq.${workerId}`)
      .order("created_at", { ascending: false }).limit(50),
    db.from("activity_logs").select("id, action, entity_type, entity_id, user_id, details, created_at")
      .eq("tenant_id", tenantId).or(`entity_id.eq.${workerId},details->>worker_id.eq.${workerId}`)
      .order("created_at", { ascending: false }).limit(50),
  ]);
  const data: ActivityRow[] = [
    ...(modern.data ?? []).map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: String(r.id ?? ""),
        action: String(r.action ?? ""),
        entity_type: String(r.entity_type ?? ""),
        entity_id: r.entity_id != null ? String(r.entity_id) : null,
        actor_user_id: r.actor_user_id != null ? String(r.actor_user_id) : null,
        details: (r.metadata as Record<string, unknown> | null) ?? {},
        created_at: String(r.created_at ?? ""),
      };
    }),
    ...(legacy.data ?? []).map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: String(r.id ?? ""),
        action: String(r.action ?? ""),
        entity_type: String(r.entity_type ?? ""),
        entity_id: r.entity_id != null ? String(r.entity_id) : null,
        actor_user_id: r.user_id != null ? String(r.user_id) : null,
        details: (r.details as Record<string, unknown> | null) ?? {},
        created_at: String(r.created_at ?? ""),
      };
    }),
  ];
  data.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const unique = dedupeNoteCreatedActivityRows(data).slice(0, 50);
  const withActors = await resolveActivityActorNames(db, unique, tenantId);
  return { data: withActors, error: modern.error && legacy.error ? modern.error : null };
}
