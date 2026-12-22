import type { SupabaseClient } from "@supabase/supabase-js";
import {
  normalizeClockInRadius,
  normalizeLocationStatus,
  normalizeLocationTimezone,
  type LocationDepartmentInput,
  type LocationStatus,
} from "./location-fields";

type DepartmentRow = { id: string; name: string };

function missingRelation(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  return error?.code === "42P01" || error?.code === "PGRST205" || /facility_departments|clock_in_radius_meters|schema cache/i.test(message);
}

export async function saveFacilityLocationSettings(
  supabase: SupabaseClient,
  tenantId: string,
  facilityId: string,
  input: {
    timezone?: string;
    clockInRadiusMeters?: number;
    departments?: LocationDepartmentInput[];
    status?: LocationStatus;
  }
) {
  const patch: Record<string, unknown> = {};
  if (input.timezone != null) patch.timezone = normalizeLocationTimezone(input.timezone);
  if (input.clockInRadiusMeters != null) patch.clock_in_radius_meters = normalizeClockInRadius(input.clockInRadiusMeters);
  if (input.status) patch.location_status = normalizeLocationStatus(input.status);

  if (Object.keys(patch).length > 0) {
    const { error } = await supabase.from("facility").update(patch).eq("tenant_id", tenantId).eq("id", facilityId);
    if (error && /location_status/i.test(error.message ?? "") && input.status) {
      const fallback = { ...patch };
      delete fallback.location_status;
      if (input.status === "inactive") fallback.archived_at = new Date().toISOString();
      if (input.status === "active") fallback.archived_at = null;
      if (Object.keys(fallback).length > 0) {
        const retry = await supabase.from("facility").update(fallback).eq("tenant_id", tenantId).eq("id", facilityId);
        if (retry.error && !missingRelation(retry.error)) throw retry.error;
      }
    } else if (error && !missingRelation(error)) {
      throw error;
    }
  }

  if (input.departments) {
    await replaceFacilityDepartments(supabase, tenantId, facilityId, input.departments);
  }
}

export async function loadFacilityDepartments(
  supabase: SupabaseClient,
  tenantId: string,
  facilityIds: string[]
): Promise<Map<string, LocationDepartmentInput[]>> {
  const byFacility = new Map<string, LocationDepartmentInput[]>();
  if (facilityIds.length === 0) return byFacility;

  const { data, error } = await supabase
    .from("facility_departments")
    .select("facility_id, department_id, positions")
    .eq("tenant_id", tenantId)
    .in("facility_id", facilityIds);
  if (error) {
    if (missingRelation(error)) return byFacility;
    throw error;
  }

  const departmentIds = [...new Set(((data ?? []) as Array<{ department_id: string }>).map((row) => row.department_id).filter(Boolean))];
  const names = new Map<string, string>();
  if (departmentIds.length > 0) {
    const catalog = await supabase.from("departments").select("id, name").eq("tenant_id", tenantId).in("id", departmentIds);
    if (catalog.error) throw catalog.error;
    for (const row of (catalog.data ?? []) as Array<{ id: string; name: string | null }>) {
      if (row.name?.trim()) names.set(row.id, row.name.trim());
    }
  }

  for (const row of (data ?? []) as Array<{
    facility_id: string;
    department_id: string;
    positions: string[] | null;
  }>) {
    const name = names.get(row.department_id);
    if (!name) continue;
    const list = byFacility.get(row.facility_id) ?? [];
    list.push({
      name,
      positions: Array.isArray(row.positions) ? row.positions.map((position) => String(position).trim()).filter(Boolean) : [],
    });
    byFacility.set(row.facility_id, list);
  }

  for (const [facilityId, departments] of byFacility) {
    departments.sort((a, b) => a.name.localeCompare(b.name));
    byFacility.set(facilityId, departments);
  }
  return byFacility;
}

async function replaceFacilityDepartments(
  supabase: SupabaseClient,
  tenantId: string,
  facilityId: string,
  departments: LocationDepartmentInput[]
) {
  const { error: deleteError } = await supabase
    .from("facility_departments")
    .delete()
    .eq("tenant_id", tenantId)
    .eq("facility_id", facilityId);
  if (deleteError) {
    if (missingRelation(deleteError)) return;
    throw deleteError;
  }

  if (departments.length === 0) return;

  const { data: catalog, error: catalogError } = await supabase
    .from("departments")
    .select("id, name")
    .eq("tenant_id", tenantId);
  if (catalogError) throw catalogError;

  const byName = new Map(
    ((catalog ?? []) as DepartmentRow[]).map((row) => [row.name.trim().toLowerCase(), row])
  );
  const rows: Array<{ tenant_id: string; facility_id: string; department_id: string; positions: string[] }> = [];

  for (const department of departments) {
    const key = department.name.trim().toLowerCase();
    let existing = byName.get(key);
    if (!existing) {
      const { data: created, error: createError } = await supabase
        .from("departments")
        .insert({ tenant_id: tenantId, name: department.name.trim() })
        .select("id, name")
        .single();
      if (createError) throw createError;
      existing = created as DepartmentRow;
      byName.set(key, existing);
    }
    rows.push({
      tenant_id: tenantId,
      facility_id: facilityId,
      department_id: existing.id,
      positions: department.positions,
    });
  }

  const { error: insertError } = await supabase.from("facility_departments").insert(rows);
  if (insertError) {
    if (missingRelation(insertError)) return;
    throw insertError;
  }
}
