import type { SupabaseClient } from "@supabase/supabase-js";
import {
  cloneScheduleFilters,
  EMPTY_SCHEDULE_FILTERS,
  type SavedScheduleView,
  type ScheduleFilterState,
} from "@/lib/scheduling/schedule-filters";
import { isSchedulingRelationMissing } from "@/lib/scheduling/eligibility-service";

type SavedViewRow = {
  id: string;
  name: string;
  filters: unknown;
  gaps: boolean | null;
  range_mode: string | null;
};

function sanitizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(
      value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  );
}

export function normalizeScheduleFilterState(raw: unknown): ScheduleFilterState {
  if (!raw || typeof raw !== "object") return cloneScheduleFilters(EMPTY_SCHEDULE_FILTERS);
  const record = raw as Record<string, unknown>;
  return {
    clients: sanitizeStringArray(record.clients),
    locations: sanitizeStringArray(record.locations),
    departments: sanitizeStringArray(record.departments),
    positions: sanitizeStringArray(record.positions),
    tags: sanitizeStringArray(record.tags),
  };
}

function mapSavedViewRow(row: SavedViewRow): SavedScheduleView {
  return {
    id: row.id,
    name: row.name,
    builtin: false,
    filters: normalizeScheduleFilterState(row.filters),
    gaps: Boolean(row.gaps),
    range: row.range_mode === "day" ? "day" : "week",
  };
}

export async function listSavedScheduleViews(
  supabase: SupabaseClient,
  tenantId: string,
  userId: string,
): Promise<{ views: SavedScheduleView[]; persisted: boolean }> {
  const { data, error } = await supabase
    .from("schedule_saved_views")
    .select("id, name, filters, gaps, range_mode")
    .eq("tenant_id", tenantId)
    .eq("user_id", userId)
    .order("updated_at", { ascending: false });

  if (error) {
    if (isSchedulingRelationMissing(error)) {
      return { views: [], persisted: false };
    }
    throw error;
  }

  return {
    views: ((data ?? []) as SavedViewRow[]).map(mapSavedViewRow),
    persisted: true,
  };
}

export async function upsertSavedScheduleView(
  supabase: SupabaseClient,
  tenantId: string,
  userId: string,
  input: {
    name: string;
    filters: ScheduleFilterState;
    gaps: boolean;
    range?: "day" | "week";
  },
): Promise<{ view: SavedScheduleView | null; persisted: boolean }> {
  const cleanName = input.name.trim().slice(0, 80);
  if (!cleanName) {
    throw new Error("View name is required.");
  }

  const normalizedFilters = normalizeScheduleFilterState(input.filters);
  const rangeMode = input.range === "day" ? "day" : "week";

  const existing = await supabase
    .from("schedule_saved_views")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("user_id", userId)
    .ilike("name", cleanName)
    .maybeSingle();

  if (existing.error) {
    if (isSchedulingRelationMissing(existing.error)) {
      return { view: null, persisted: false };
    }
    throw existing.error;
  }

  const payload = {
    tenant_id: tenantId,
    user_id: userId,
    name: cleanName,
    filters: normalizedFilters,
    gaps: Boolean(input.gaps),
    range_mode: rangeMode,
  };

  const result = existing.data?.id
    ? await supabase
        .from("schedule_saved_views")
        .update(payload)
        .eq("tenant_id", tenantId)
        .eq("user_id", userId)
        .eq("id", existing.data.id)
        .select("id, name, filters, gaps, range_mode")
        .single()
    : await supabase
        .from("schedule_saved_views")
        .insert(payload)
        .select("id, name, filters, gaps, range_mode")
        .single();

  if (result.error) {
    if (isSchedulingRelationMissing(result.error)) {
      return { view: null, persisted: false };
    }
    throw result.error;
  }

  return {
    view: mapSavedViewRow(result.data as SavedViewRow),
    persisted: true,
  };
}

export async function deleteSavedScheduleView(
  supabase: SupabaseClient,
  tenantId: string,
  userId: string,
  viewId: string,
): Promise<{ deleted: boolean; persisted: boolean }> {
  const { data, error } = await supabase
    .from("schedule_saved_views")
    .delete()
    .eq("tenant_id", tenantId)
    .eq("user_id", userId)
    .eq("id", viewId)
    .select("id")
    .maybeSingle();

  if (error) {
    if (isSchedulingRelationMissing(error)) {
      return { deleted: false, persisted: false };
    }
    throw error;
  }
  return { deleted: Boolean(data?.id), persisted: true };
}
