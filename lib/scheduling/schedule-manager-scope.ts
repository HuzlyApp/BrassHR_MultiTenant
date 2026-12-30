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

export const EMPTY_SCOPED_SCHEDULE_LOCATION_SCOPE: ScheduleLocationScope = {
  isScoped: true,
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
 * Admins/owners/godAdmins retain full-tenant access. Managers fail closed when no locations are assigned.
 * Other staff stay unscoped until location rows exist.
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
  const managerMustBeScoped = role === "manager";
  if (typeof (supabase as { from?: unknown } | null)?.from !== "function") {
    return managerMustBeScoped ? EMPTY_SCOPED_SCHEDULE_LOCATION_SCOPE : UNSCOPED_SCHEDULE_LOCATION_SCOPE;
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
      .in("scope_type", ["location", "client"]),
  ]);

  if (fmRes.error && !isMissingScopeSchemaError(fmRes.error)) {
    throw fmRes.error;
  }
  if (extRes.error && !isMissingScopeSchemaError(extRes.error)) {
    throw extRes.error;
  }

  const schemaMissing =
    (Boolean(fmRes.error) && isMissingScopeSchemaError(fmRes.error)) ||
    (Boolean(extRes.error) && isMissingScopeSchemaError(extRes.error));
  if (schemaMissing && managerMustBeScoped) {
    return EMPTY_SCOPED_SCHEDULE_LOCATION_SCOPE;
  }

  const fmRows = (fmRes.data ?? []) as Array<{ facility_id?: string | null; client_id?: string | null }>;
  const extRows = (extRes.data ?? []) as Array<{
    scope_type?: string | null;
    scope_value?: string | null;
    scope_label?: string | null;
  }>;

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
    const scopeType = norm(row.scope_type);
    if (scopeType === "client") {
      if (row.scope_value) directClientIds.add(String(row.scope_value).trim());
      if (val) locationValues.add(val);
      if (lbl) locationValues.add(lbl);
      continue;
    }
    if (val) locationValues.add(val);
    if (lbl) locationValues.add(lbl);
  }

  if (directFacilityIds.size === 0 && directClientIds.size === 0 && locationValues.size === 0) {
    return managerMustBeScoped ? EMPTY_SCOPED_SCHEDULE_LOCATION_SCOPE : UNSCOPED_SCHEDULE_LOCATION_SCOPE;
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
  const rows = (data ?? []) as Array<{ id: string; facility_id?: string | null }>;
  const found = new Set(rows.map((row) => String(row.id)));
  for (const id of uniqueIds) {
    if (!found.has(id)) {
      throw new SchedulingError("This shift is outside your assigned scope.", "FORBIDDEN", 403);
    }
  }
  for (const row of rows) {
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

export function isClientAllowedByScope(
  scope: ScheduleLocationScope,
  clientId: string | null | undefined,
): boolean {
  if (!scope.isScoped) return true;
  if (!clientId) return false;
  return scope.clientIds.includes(clientId);
}

export function assertClientInScope(
  scope: ScheduleLocationScope,
  clientId: string | null | undefined,
): void {
  if (!isClientAllowedByScope(scope, clientId)) {
    throw new SchedulingError("This client is outside your assigned scope.", "FORBIDDEN", 403);
  }
}

export async function loadShiftFacilityMap(
  supabase: SupabaseClient,
  tenantId: string,
  shiftIds: string[],
): Promise<Map<string, string | null>> {
  const map = new Map<string, string | null>();
  const uniqueIds = [...new Set(shiftIds.filter(Boolean))];
  if (uniqueIds.length === 0) return map;
  const { data, error } = await supabase
    .from("employee_schedule_shifts")
    .select("id, facility_id")
    .eq("tenant_id", tenantId)
    .in("id", uniqueIds);
  if (error) throw error;
  for (const row of (data ?? []) as Array<{ id: string; facility_id?: string | null }>) {
    map.set(String(row.id), row.facility_id ? String(row.facility_id) : null);
  }
  return map;
}

function isIgnorableWorkerLinkError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  const message = String(error.message ?? "");
  return (
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST205" ||
    /does not exist|schema cache/i.test(message)
  );
}

export async function resolveScopedWorkerIds(
  supabase: SupabaseClient,
  tenantId: string,
  scope: ScheduleLocationScope,
): Promise<{ employmentWorkerIds: Set<string>; candidateWorkerIds: Set<string> } | null> {
  if (!scope.isScoped) return null;
  const employmentWorkerIds = new Set<string>();
  const candidateWorkerIds = new Set<string>();
  if (scope.facilityIds.length === 0 && scope.clientIds.length === 0) {
    return { employmentWorkerIds, candidateWorkerIds };
  }

  const facilitySet = new Set(scope.facilityIds);
  const clientSet = new Set(scope.clientIds);

  const [shiftsRes, fpRes, asgRes, qualRes] = await Promise.all([
    scope.facilityIds.length > 0
      ? supabase
          .from("employee_schedule_shifts")
          .select("worker_id")
          .eq("tenant_id", tenantId)
          .in("facility_id", scope.facilityIds)
          .not("worker_id", "is", null)
      : Promise.resolve({ data: [] as unknown[], error: null }),
    scope.facilityIds.length > 0
      ? supabase
          .from("facility_people")
          .select("worker_id, applicant_id")
          .eq("tenant_id", tenantId)
          .in("facility_id", scope.facilityIds)
      : Promise.resolve({ data: [] as unknown[], error: null }),
    supabase
      .from("worker_shift_assignments")
      .select("worker_id, facility_id, client_id, status")
      .eq("tenant_id", tenantId)
      .neq("status", "cancelled"),
    supabase
      .from("worker_qualifications")
      .select("worker_id, facility_id, client_id, status")
      .eq("tenant_id", tenantId)
      .neq("status", "revoked"),
  ]);

  if (shiftsRes.error && !isIgnorableWorkerLinkError(shiftsRes.error)) throw shiftsRes.error;
  if (fpRes.error && !isIgnorableWorkerLinkError(fpRes.error)) throw fpRes.error;
  if (asgRes.error && !isIgnorableWorkerLinkError(asgRes.error)) throw asgRes.error;
  if (qualRes.error && !isIgnorableWorkerLinkError(qualRes.error)) throw qualRes.error;

  const extraLookupIds = new Set<string>();
  for (const row of (shiftsRes.data ?? []) as Array<{ worker_id?: string | null }>) {
    if (row.worker_id) employmentWorkerIds.add(String(row.worker_id));
  }
  for (const row of (fpRes.data ?? []) as Array<{ worker_id?: string | null; applicant_id?: string | null }>) {
    if (row.worker_id) employmentWorkerIds.add(String(row.worker_id));
    if (row.applicant_id) candidateWorkerIds.add(String(row.applicant_id));
  }
  for (const row of (asgRes.data ?? []) as Array<{
    worker_id?: string | null;
    facility_id?: string | null;
    client_id?: string | null;
  }>) {
    const inScope =
      (row.facility_id && facilitySet.has(String(row.facility_id))) ||
      (row.client_id && clientSet.has(String(row.client_id)));
    if (inScope && row.worker_id) {
      extraLookupIds.add(String(row.worker_id));
      employmentWorkerIds.add(String(row.worker_id));
      candidateWorkerIds.add(String(row.worker_id));
    }
  }
  for (const row of (qualRes.data ?? []) as Array<{
    worker_id?: string | null;
    facility_id?: string | null;
    client_id?: string | null;
  }>) {
    const inScope =
      (row.facility_id && facilitySet.has(String(row.facility_id))) ||
      (row.client_id && clientSet.has(String(row.client_id)));
    if (inScope && row.worker_id) {
      employmentWorkerIds.add(String(row.worker_id));
    }
  }

  const allKnownIds = [...new Set([...employmentWorkerIds, ...candidateWorkerIds, ...extraLookupIds])];
  if (allKnownIds.length > 0) {
    const { data: workersRows, error: workersErr } = await supabase
      .from("workers")
      .select("id, candidate_id")
      .eq("tenant_id", tenantId);
    if (workersErr && !isIgnorableWorkerLinkError(workersErr)) throw workersErr;
    for (const w of (workersRows ?? []) as Array<{ id?: string | null; candidate_id?: string | null }>) {
      const empId = w.id ? String(w.id) : null;
      const candId = w.candidate_id ? String(w.candidate_id) : null;
      if ((empId && employmentWorkerIds.has(empId)) || (candId && candidateWorkerIds.has(candId))) {
        if (empId) employmentWorkerIds.add(empId);
        if (candId) candidateWorkerIds.add(candId);
      }
    }
  }

  return { employmentWorkerIds, candidateWorkerIds };
}

export async function assertWorkerInScheduleScope(
  supabase: SupabaseClient,
  tenantId: string,
  scope: ScheduleLocationScope,
  workerOrCandidateId: string,
  options?: { requirePositiveMatch?: boolean },
): Promise<void> {
  if (!scope.isScoped) return;
  if (scope.facilityIds.length === 0 && scope.clientIds.length === 0) {
    throw new SchedulingError("This worker is outside your assigned location scope.", "FORBIDDEN", 403);
  }

  const { data: empRow } = await supabase
    .from("workers")
    .select("id, candidate_id")
    .eq("tenant_id", tenantId)
    .or(`id.eq.${workerOrCandidateId},candidate_id.eq.${workerOrCandidateId}`)
    .limit(1)
    .maybeSingle();

  const empId = (empRow as { id?: string | null } | null)?.id
    ? String((empRow as { id: string }).id)
    : null;
  const candId = (empRow as { candidate_id?: string | null } | null)?.candidate_id
    ? String((empRow as { candidate_id: string }).candidate_id)
    : null;

  const empKeys = [...new Set([empId, workerOrCandidateId].filter((v): v is string => Boolean(v)))];
  const candKeys = [...new Set([candId, workerOrCandidateId].filter((v): v is string => Boolean(v)))];
  const allKeys = [...new Set([...empKeys, ...candKeys])];

  const [shiftsRes, fpEmpRes, fpCandRes, asgRes, qualRes] = await Promise.all([
    supabase
      .from("employee_schedule_shifts")
      .select("facility_id")
      .eq("tenant_id", tenantId)
      .in("worker_id", empKeys),
    supabase
      .from("facility_people")
      .select("facility_id")
      .eq("tenant_id", tenantId)
      .in("worker_id", empKeys),
    supabase
      .from("facility_people")
      .select("facility_id")
      .eq("tenant_id", tenantId)
      .in("applicant_id", candKeys),
    supabase
      .from("worker_shift_assignments")
      .select("facility_id, client_id, status")
      .eq("tenant_id", tenantId)
      .in("worker_id", allKeys)
      .neq("status", "cancelled"),
    supabase
      .from("worker_qualifications")
      .select("facility_id, client_id, status")
      .eq("tenant_id", tenantId)
      .in("worker_id", empKeys)
      .neq("status", "revoked"),
  ]);

  for (const res of [shiftsRes, fpEmpRes, fpCandRes, asgRes, qualRes]) {
    if (res.error && !isIgnorableWorkerLinkError(res.error)) throw res.error;
  }

  const facilitySet = new Set(scope.facilityIds);
  const clientSet = new Set(scope.clientIds);
  let hasInScopeLink = false;
  let hasOutOfScopeLink = false;

  const classify = (facilityId?: string | null, clientId?: string | null) => {
    const fid = facilityId ? String(facilityId) : null;
    const cid = clientId ? String(clientId) : null;
    if ((fid && facilitySet.has(fid)) || (cid && clientSet.has(cid))) {
      hasInScopeLink = true;
    } else if (fid || cid) {
      hasOutOfScopeLink = true;
    }
  };

  for (const r of (shiftsRes.data ?? []) as Array<{ facility_id?: string | null }>) classify(r.facility_id, null);
  for (const r of (fpEmpRes.data ?? []) as Array<{ facility_id?: string | null }>) classify(r.facility_id, null);
  for (const r of (fpCandRes.data ?? []) as Array<{ facility_id?: string | null }>) classify(r.facility_id, null);
  for (const r of (asgRes.data ?? []) as Array<{ facility_id?: string | null; client_id?: string | null }>) {
    classify(r.facility_id, r.client_id);
  }
  for (const r of (qualRes.data ?? []) as Array<{ facility_id?: string | null; client_id?: string | null }>) {
    classify(r.facility_id, r.client_id);
  }

  if (hasInScopeLink) return;
  if (options?.requirePositiveMatch || hasOutOfScopeLink) {
    throw new SchedulingError("This worker is outside your assigned location scope.", "FORBIDDEN", 403);
  }
}

/**
 * Only Admin (including owner and god-admin) can force-override missing/expired
 * required credentials or missing client clearance when assigning a shift
 * (FSD CRPERM.admin.override = true, CRPERM.manager.override = false).
 */
export function canOverrideScheduleCredentials(input: {
  role?: string | null;
  godAdmin?: boolean;
}): boolean {
  if (input.godAdmin) return true;
  return parseAppRole(input.role) === "admin";
}

export function assertCanOverrideScheduleCredentials(input: {
  role?: string | null;
  godAdmin?: boolean;
}): void {
  if (!canOverrideScheduleCredentials(input)) {
    throw new SchedulingError(
      "Only an Admin can override credential or clearance blocks.",
      "FORBIDDEN",
      403,
    );
  }
}
