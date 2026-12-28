import type { SupabaseClient } from "@supabase/supabase-js";
import { parseAppRole } from "@/lib/auth/app-role";
import { SchedulingError } from "@/lib/scheduling/v1-contract";

export type ScheduleLocationScope = {
  isScoped: boolean;
  facilityIds: string[];
  clientIds: string[];
  facilityNames: string[];
};

export const UNSCOPED_SCHEDULE_LOCATION_SCOPE: ScheduleLocationScope = {
  isScoped: false,
  facilityIds: [],
  clientIds: [],
  facilityNames: [],
};

function isMissingScopeSchemaError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  const message = String(error.message ?? "");
  return (
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST205" ||
    /facility_manager_facilities|external_user_scopes|does not exist|schema cache/i.test(message)
  );
}

function norm(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

/**
 * Resolves location/client scope for Managers and scoped staff users (FSD REM-ADM-05 / ROLE-002).
 * Reads existing `facility_manager_facilities` and `external_user_scopes` (location/client) assignments.
 * Admins/owners/godAdmins and users without configured scope entries retain full-tenant access.
 */
export async function resolveScheduleManagerScope(
  supabase: SupabaseClient,
  auth: { userId: string; role?: string | null; godAdmin?: boolean },
  tenantId: string,
): Promise<ScheduleLocationScope> {
  if (auth.godAdmin) return UNSCOPED_SCHEDULE_LOCATION_SCOPE;
  const role = parseAppRole(auth.role) ?? "";
  if (role === "admin" || role === "owner") {
    return UNSCOPED_SCHEDULE_LOCATION_SCOPE;
  }
  if (typeof (supabase as { from?: unknown } | null)?.from !== "function") {
    return UNSCOPED_SCHEDULE_LOCATION_SCOPE;
  }

  const [fmRes, extRes] = await Promise.all([
    supabase
      .from("facility_manager_facilities")
      .select("facility_id, client_id")
      .eq("tenant_id", tenantId)
      .eq("user_id", auth.userId),
    supabase
      .from("external_user_scopes")
      .select("scope_type, scope_value, scope_label")
      .eq("tenant_id", tenantId)
      .eq("user_id", auth.userId)
      .eq("scope_type", "location"),
  ]);

  if (fmRes.error && !isMissingScopeSchemaError(fmRes.error)) {
    throw fmRes.error;
  }
  if (extRes.error && !isMissingScopeSchemaError(extRes.error)) {
    throw extRes.error;
  }

  const fmRows = (fmRes.data ?? []) as Array<{ facility_id?: string | null; client_id?: string | null }>;
  const extRows = (extRes.data ?? []) as Array<{ scope_value?: string | null; scope_label?: string | null }>;

  const directFacilityIds = new Set<string>();
  const directClientIds = new Set<string>();
  const locationValues = new Set<string>();

  for (const row of fmRows) {
    if (row.facility_id) directFacilityIds.add(String(row.facility_id));
    if (row.client_id) directClientIds.add(String(row.client_id));
  }
  for (const row of extRows) {
    const val = norm(row.scope_value);
    const lbl = norm(row.scope_label);
    if (val) locationValues.add(val);
    if (lbl) locationValues.add(lbl);
  }

  if (directFacilityIds.size === 0 && directClientIds.size === 0 && locationValues.size === 0) {
    return UNSCOPED_SCHEDULE_LOCATION_SCOPE;
  }

  const { data: facilityRows, error: facilityError } = await supabase
    .from("facility")
    .select("id, name, client_id")
    .eq("tenant_id", tenantId)
    .is("archived_at", null);

  if (facilityError) throw facilityError;

  const allowedFacilityIds = new Set<string>();
  const allowedFacilityNames = new Set<string>();
  const allowedClientIds = new Set<string>();

  for (const facility of (facilityRows ?? []) as Array<{ id: string; name?: string | null; client_id?: string | null }>) {
    const id = String(facility.id);
    const name = facility.name?.trim() || "";
    const clientId = facility.client_id ? String(facility.client_id) : null;
    const matchesDirect = directFacilityIds.has(id);
    const matchesClient = Boolean(clientId && (directClientIds.has(clientId) || locationValues.has(norm(clientId))));
    const matchesExtLocation =
      locationValues.has(norm(id)) || (Boolean(name) && locationValues.has(norm(name)));

    if (matchesDirect || matchesClient || matchesExtLocation) {
      allowedFacilityIds.add(id);
      if (name) allowedFacilityNames.add(name);
      if (clientId) allowedClientIds.add(clientId);
    }
  }

  for (const cid of directClientIds) {
    allowedClientIds.add(cid);
  }

  return {
    isScoped: true,
    facilityIds: [...allowedFacilityIds],
    clientIds: [...allowedClientIds],
    facilityNames: [...allowedFacilityNames],
  };
}

export function isFacilityAllowedByScope(
  scope: ScheduleLocationScope,
  facilityId: string | null | undefined,
): boolean {
  if (!scope.isScoped) return true;
  if (!facilityId) return false;
  return scope.facilityIds.includes(facilityId);
}

export function assertFacilityInScope(
  scope: ScheduleLocationScope,
  facilityId: string | null | undefined,
): void {
  if (!isFacilityAllowedByScope(scope, facilityId)) {
    throw new SchedulingError("This location is outside your assigned scope.", "FORBIDDEN", 403);
  }
}

export async function assertShiftIdsInScope(
  supabase: SupabaseClient,
  tenantId: string,
  scope: ScheduleLocationScope,
  shiftIds: string[],
): Promise<void> {
  if (!scope.isScoped || shiftIds.length === 0) return;
  const uniqueIds = [...new Set(shiftIds.filter(Boolean))];
  if (uniqueIds.length === 0) return;
  const { data, error } = await supabase
    .from("employee_schedule_shifts")
    .select("id, facility_id")
    .eq("tenant_id", tenantId)
    .in("id", uniqueIds);
  if (error) throw error;
  for (const row of (data ?? []) as Array<{ id: string; facility_id?: string | null }>) {
    assertFacilityInScope(scope, row.facility_id);
  }
}

export function filterShiftsByScope<T extends { facilityId?: string | null; facility_id?: string | null }>(
  shifts: T[],
  scope: ScheduleLocationScope,
): T[] {
  if (!scope.isScoped) return shifts;
  const allowed = new Set(scope.facilityIds);
  return shifts.filter((shift) => {
    const fid = shift.facilityId ?? shift.facility_id ?? null;
    return Boolean(fid && allowed.has(fid));
  });
}

export function filterFacilitiesByScope<T extends { id: string }>(
  facilities: T[],
  scope: ScheduleLocationScope,
): T[] {
  if (!scope.isScoped) return facilities;
  const allowed = new Set(scope.facilityIds);
  return facilities.filter((facility) => allowed.has(facility.id));
}
