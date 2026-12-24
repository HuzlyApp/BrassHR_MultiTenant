import type { SupabaseClient } from "@supabase/supabase-js";
import { queryInChunks } from "@/lib/supabase/chunked-in-query";
import { parseFacilityTypeFromAbout } from "./address";
import { logFacilityTenantDebug } from "./tenant-scope";
import { loadFacilityDepartments } from "./location-service";
import { normalizeLocationStatus } from "./location-fields";
import type {
  FacilityAssignedWorker,
  FacilityAssignableCandidate,
  FacilityManagementItem,
  FacilitiesListResponse,
} from "./types";

type FacilityRow = {
  id: string;
  client_id: string;
  tenant_id: string;
  name: string | null;
  address: string | null;
  phone: string | null;
  about: string | null;
  created_at: string;
  archived_at?: string | null;
  timezone?: string | null;
  clock_in_radius_meters?: number | null;
  location_status?: string | null;
};

type ShiftRow = {
  id: string;
  facility_id: string | null;
};

type AssignmentRow = {
  id: string;
  shift_id: string;
  worker_id: string;
  assigned_at: string;
  status: string;
};

type WorkerRow = {
  id: string;
  user_id: string | null;
  first_name: string | null;
  last_name: string | null;
  job_role: string | null;
  status: string | null;
  city: string | null;
  state: string | null;
  email?: string | null;
};

type EmploymentWorkerRow = {
  id: string;
  candidate_id: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  job_role: string | null;
  status: string | null;
  location: string | null;
};

async function loadAssignmentCountsByFacility(
  supabase: SupabaseClient,
  tenantId: string
): Promise<Map<string, number>> {
  const { data: shiftRows, error: shiftError } = await supabase
    .from("shifts")
    .select("id, facility_id")
    .eq("tenant_id", tenantId);
  if (shiftError) throw shiftError;

  const shifts = (shiftRows ?? []) as ShiftRow[];
  const shiftIds = shifts.map((row) => row.id).filter(Boolean);
  if (shiftIds.length === 0) return new Map();

  const shiftToFacility = new Map<string, string>();
  for (const shift of shifts) {
    if (shift.facility_id) shiftToFacility.set(shift.id, String(shift.facility_id));
  }

  const { data: assignmentRows, error: assignmentError } = await queryInChunks(
    shiftIds,
    (chunk) =>
      supabase
        .from("worker_shift_assignments")
        .select("id, shift_id, worker_id")
        .neq("status", "cancelled")
        .eq("tenant_id", tenantId)
        .in("shift_id", chunk)
  );
  if (assignmentError) throw assignmentError;

  const counts = new Map<string, number>();
  const seen = new Map<string, Set<string>>();

  for (const assignment of (assignmentRows ?? []) as AssignmentRow[]) {
    const facilityId = shiftToFacility.get(assignment.shift_id);
    if (!facilityId) continue;

    const workerKey = String(assignment.worker_id);
    const facilityWorkers = seen.get(facilityId) ?? new Set<string>();
    if (facilityWorkers.has(workerKey)) continue;
    facilityWorkers.add(workerKey);
    seen.set(facilityId, facilityWorkers);
    counts.set(facilityId, (counts.get(facilityId) ?? 0) + 1);
  }

  return counts;
}

export async function loadFacilityReferencesForTenant(
  supabase: SupabaseClient,
  tenantId: string,
  clientId?: string,
  archived = false
) {
  let query = supabase
    .from("facility")
    .select("id, client_id, name, archived_at")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false });
  if (clientId) query = query.eq("client_id", clientId);

  const clientResult = await supabase
    .from("clients")
    .select("id, company_name, archived_at")
    .eq("tenant_id", tenantId)
    .order("company_name");
  if (clientResult.error) throw clientResult.error;

  const activeClients = (clientResult.data ?? []).filter((client) => !client.archived_at);
  const archivedClientIds = (clientResult.data ?? [])
    .filter((client) => client.archived_at)
    .map((client) => String(client.id));
  const activeClientIds = new Set(activeClients.map((client) => String(client.id)));

  query = archived
    ? query.or(`archived_at.not.is.null${archivedClientIds.length ? `,client_id.in.(${archivedClientIds.join(",")})` : ""}`)
    : query.is("archived_at", null);

  const { data: facilityRows, error: facilityError } = await query;
  if (facilityError) throw facilityError;

  const visibleFacilityRows = archived
    ? ((facilityRows ?? []) as Array<{ id: string; client_id: string | null; name: string | null; archived_at?: string | null }>).filter(
        (row) => row.archived_at || (row.client_id ? archivedClientIds.includes(String(row.client_id)) : false)
      )
    : ((facilityRows ?? []) as Array<{ id: string; client_id: string | null; name: string | null; archived_at?: string | null }>).filter(
        (row) => !row.client_id || activeClientIds.has(String(row.client_id))
      );

  return {
    clients: activeClients.map((client) => ({
      id: String(client.id),
      name: String(client.company_name || "Client organization"),
    })),
    facilities: visibleFacilityRows.map((row) => ({
      id: row.id,
      clientId: row.client_id ?? null,
      name: row.name?.trim() || "Unnamed facility",
    })),
    meta: { tenantId, total: visibleFacilityRows.length },
  };
}

export async function loadFacilitiesForTenant(
  supabase: SupabaseClient,
  tenantId: string,
  clientId?: string,
  archived = false
): Promise<FacilitiesListResponse> {
  const baseSelect = "id, tenant_id, client_id, name, address, phone, about, created_at, archived_at";
  const locationSelect = `${baseSelect}, timezone, clock_in_radius_meters, location_status`;
  let query = supabase.from("facility")
    .select(locationSelect)
    .eq("tenant_id", tenantId).order("created_at", { ascending: false });
  if (clientId) query = query.eq("client_id", clientId);
  const [assignmentCounts, clientResult] = await Promise.all([
    loadAssignmentCountsByFacility(supabase, tenantId),
    supabase.from("clients").select("id, company_name, archived_at").eq("tenant_id", tenantId).order("company_name"),
  ]);
  if (clientResult.error) throw clientResult.error;
  const activeClients = (clientResult.data ?? []).filter(client => !client.archived_at);
  const archivedClientIds = (clientResult.data ?? []).filter(client => client.archived_at).map(client => String(client.id));
  const clientNames = new Map((clientResult.data ?? []).map(client => [String(client.id), String(client.company_name || "Client organization")]));
  query = archived
    ? query.or(`archived_at.not.is.null${archivedClientIds.length ? `,client_id.in.(${archivedClientIds.join(",")})` : ""}`)
    : query.is("archived_at", null);
  let facilityRows: FacilityRow[] | null = null;
  let facilityError: { message?: string } | null = null;
  {
    const loaded = await query;
    facilityRows = (loaded.data ?? null) as FacilityRow[] | null;
    facilityError = loaded.error;
  }
  if (facilityError && /location_status/i.test(facilityError.message ?? "")) {
    let withoutStatus = supabase.from("facility")
      .select(`${baseSelect}, timezone, clock_in_radius_meters`)
      .eq("tenant_id", tenantId).order("created_at", { ascending: false });
    if (clientId) withoutStatus = withoutStatus.eq("client_id", clientId);
    withoutStatus = archived
      ? withoutStatus.or(`archived_at.not.is.null${archivedClientIds.length ? `,client_id.in.(${archivedClientIds.join(",")})` : ""}`)
      : withoutStatus.is("archived_at", null);
    const statusRetry = await withoutStatus;
    facilityRows = (statusRetry.data ?? null) as FacilityRow[] | null;
    facilityError = statusRetry.error;
  }
  if (facilityError && /timezone|clock_in_radius_meters/i.test(facilityError.message ?? "")) {
    let fallback = supabase.from("facility")
      .select(baseSelect)
      .eq("tenant_id", tenantId).order("created_at", { ascending: false });
    if (clientId) fallback = fallback.eq("client_id", clientId);
    fallback = archived
      ? fallback.or(`archived_at.not.is.null${archivedClientIds.length ? `,client_id.in.(${archivedClientIds.join(",")})` : ""}`)
      : fallback.is("archived_at", null);
    const retry = await fallback;
    facilityRows = (retry.data ?? null) as FacilityRow[] | null;
    facilityError = retry.error;
  }
  if (facilityError) throw facilityError;

  const activeClientIds = new Set(activeClients.map(client => String(client.id)));
  const visibleFacilityRows = archived
    ? ((facilityRows ?? []) as FacilityRow[]).filter(row => row.archived_at || archivedClientIds.includes(String(row.client_id)))
    : ((facilityRows ?? []) as FacilityRow[]).filter(
        (row) => !row.client_id || activeClientIds.has(String(row.client_id))
      );
  const departmentsByFacility = await loadFacilityDepartments(
    supabase,
    tenantId,
    visibleFacilityRows.map((row) => row.id)
  );

  const facilities = visibleFacilityRows.map((row) => {
    const departments = departmentsByFacility.get(row.id) ?? [];
    return {
      id: row.id,
      clientId: row.client_id,
      clientName: row.client_id ? clientNames.get(String(row.client_id)) ?? null : null,
      name: row.name?.trim() || "Unnamed facility",
      address: row.address?.trim() || null,
      phone: row.phone?.trim() || null,
      facilityType: parseFacilityTypeFromAbout(row.about) || null,
      createdAt: row.created_at,
      assignedCount: assignmentCounts.get(row.id) ?? 0,
      timezone: row.timezone?.trim() || "America/New_York",
      clockInRadiusMeters: row.clock_in_radius_meters ?? 150,
      departmentCount: departments.length,
      departments,
      archivedAt: row.archived_at ?? null,
      status: normalizeLocationStatus(row.location_status, row.archived_at),
    };
  }) satisfies FacilityManagementItem[];

  logFacilityTenantDebug("load-facilities-for-tenant", {
    tenantId,
    facilityCount: facilities.length,
    withAssignments: facilities.filter((item) => item.assignedCount > 0).length,
  });

  return {
    clients: activeClients.map((client) => ({ id: String(client.id), name: String(client.company_name || "Client organization") })),
    facilities,
    meta: { tenantId, total: facilities.length },
  };
}

async function resolveWorkersByAssignmentIds(
  supabase: SupabaseClient,
  tenantId: string,
  workerIds: string[]
): Promise<Map<string, WorkerRow>> {
  if (workerIds.length === 0) return new Map();

  const uniqueIds = [...new Set(workerIds)];
  const { data: byUserId, error: byUserIdError } = await supabase
    .from("worker")
    .select("id, user_id, first_name, last_name, job_role, status, city, state")
    .eq("tenant_id", tenantId)
    .in("user_id", uniqueIds);
  if (byUserIdError) throw byUserIdError;

  const { data: byWorkerId, error: byWorkerIdError } = await supabase
    .from("worker")
    .select("id, user_id, first_name, last_name, job_role, status, city, state")
    .eq("tenant_id", tenantId)
    .in("id", uniqueIds);
  if (byWorkerIdError) throw byWorkerIdError;

  const workerByKey = new Map<string, WorkerRow>();
  for (const worker of [...((byUserId ?? []) as WorkerRow[]), ...((byWorkerId ?? []) as WorkerRow[])]) {
    workerByKey.set(worker.id, worker);
    if (worker.user_id) workerByKey.set(String(worker.user_id), worker);
  }
  return workerByKey;
}

export async function loadAssignedWorkersForFacility(
  supabase: SupabaseClient,
  tenantId: string,
  facilityId: string
): Promise<FacilityAssignedWorker[]> {
  const { data: facility, error: facilityError } = await supabase
    .from("facility")
    .select("id")
    .eq("id", facilityId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (facilityError) throw facilityError;
  if (!facility?.id) {
    throw new Error("Facility not found.");
  }

  const { data: shiftRows, error: shiftError } = await supabase
    .from("shifts")
    .select("id, facility_id")
    .eq("tenant_id", tenantId)
    .eq("facility_id", facilityId);
  if (shiftError) throw shiftError;

  const shiftIds = ((shiftRows ?? []) as ShiftRow[]).map((row) => row.id).filter(Boolean);
  if (shiftIds.length === 0) return [];

  const { data: assignmentRows, error: assignmentError } = await supabase
    .from("worker_shift_assignments")
    .select("id, shift_id, worker_id, assigned_at, status")
    .neq("status", "cancelled")
    .eq("tenant_id", tenantId)
    .in("shift_id", shiftIds)
    .order("assigned_at", { ascending: false });
  if (assignmentError) throw assignmentError;

  const assignments = (assignmentRows ?? []) as AssignmentRow[];
  const workerIds = assignments.map((row) => String(row.worker_id));
  const workerByKey = await resolveWorkersByAssignmentIds(supabase, tenantId, workerIds);

  const results: FacilityAssignedWorker[] = [];
  const seenWorkerIds = new Set<string>();

  for (const assignment of assignments) {
    const worker =
      workerByKey.get(String(assignment.worker_id)) ??
      [...workerByKey.values()].find((row) => row.id === assignment.worker_id);

    const workerId = worker?.id ?? String(assignment.worker_id);
    if (seenWorkerIds.has(workerId)) continue;
    seenWorkerIds.add(workerId);

    const city = worker?.city?.trim() || null;
    const state = worker?.state?.trim() || null;
    const location = [city, state].filter(Boolean).join(", ") || "—";

    results.push({
      workerId,
      assignmentId: assignment.id,
      assignedAt: assignment.assigned_at,
      assignmentStatus: assignment.status,
      firstName: worker?.first_name ?? null,
      lastName: worker?.last_name ?? null,
      jobRole: worker?.job_role ?? null,
      status: worker?.status ?? null,
      city,
      state,
      location,
    });
  }

  logFacilityTenantDebug("load-assigned-workers", {
    tenantId,
    facilityId,
    assignmentCount: results.length,
  });

  return results;
}

function workerDisplayName(worker: Pick<WorkerRow, "first_name" | "last_name">): string {
  const name = `${worker.first_name ?? ""} ${worker.last_name ?? ""}`.trim();
  return name || "Unnamed worker";
}

export async function loadAssignableCandidatesForFacility(
  supabase: SupabaseClient,
  tenantId: string,
  facilityId: string
): Promise<FacilityAssignableCandidate[]> {
  const { data: facility, error: facilityError } = await supabase
    .from("facility")
    .select("id")
    .eq("id", facilityId)
    .eq("tenant_id", tenantId)
    .is("archived_at", null)
    .maybeSingle();
  if (facilityError) throw facilityError;
  if (!facility?.id) {
    throw new Error("Facility not found.");
  }

  const { data: shiftRows, error: shiftError } = await supabase
    .from("shifts")
    .select("id, facility_id")
    .eq("tenant_id", tenantId)
    .eq("facility_id", facilityId);
  if (shiftError) throw shiftError;

  const shiftIds = ((shiftRows ?? []) as ShiftRow[]).map((row) => row.id).filter(Boolean);
  const assignedWorkerKeys = new Set<string>();

  if (shiftIds.length > 0) {
    const { data: assignmentRows, error: assignmentError } = await supabase
      .from("worker_shift_assignments")
      .select("worker_id")
      .neq("status", "cancelled")
      .eq("tenant_id", tenantId)
      .in("shift_id", shiftIds);
    if (assignmentError) throw assignmentError;

    for (const row of (assignmentRows ?? []) as Array<{ worker_id?: string | null }>) {
      const workerKey = String(row.worker_id ?? "").trim();
      if (workerKey) assignedWorkerKeys.add(workerKey);
    }
  }

  // Facility assignment is for employment workers (People → Workers), not hiring-pipeline candidates.
  const { data: employmentRows, error: employmentError } = await supabase
    .from("workers")
    .select("id, candidate_id, first_name, last_name, email, job_role, status, location")
    .eq("tenant_id", tenantId)
    .eq("conversion_status", "converted")
    .is("archived_at", null)
    .order("first_name", { ascending: true })
    .order("last_name", { ascending: true })
    .limit(500);
  if (employmentError) throw employmentError;

  const employmentWorkers = (employmentRows ?? []) as EmploymentWorkerRow[];
  const candidateIds = Array.from(
    new Set(
      employmentWorkers
        .map((row) => String(row.candidate_id ?? "").trim())
        .filter(Boolean)
    )
  );

  const linkedWorkerByCandidateId = new Map<string, WorkerRow>();
  if (candidateIds.length > 0) {
    const { data: linkedWorkers, error: linkedError } = await supabase
      .from("worker")
      .select("id, user_id, first_name, last_name, email, job_role, status, city, state")
      .eq("tenant_id", tenantId)
      .in("id", candidateIds);
    if (linkedError) throw linkedError;
    for (const row of (linkedWorkers ?? []) as WorkerRow[]) {
      linkedWorkerByCandidateId.set(String(row.id), row);
    }
  }

  const candidates: FacilityAssignableCandidate[] = [];

  for (const employment of employmentWorkers) {
    const candidateId = String(employment.candidate_id ?? "").trim();
    // Assignment APIs resolve against public.worker via candidate_id.
    if (!candidateId) continue;

    const linked = linkedWorkerByCandidateId.get(candidateId);
    const userId = linked?.user_id ? String(linked.user_id).trim() : "";
    const alreadyAssigned =
      assignedWorkerKeys.has(candidateId) || (userId ? assignedWorkerKeys.has(userId) : false);
    if (alreadyAssigned) continue;

    const location =
      employment.location?.trim() ||
      [linked?.city?.trim() || null, linked?.state?.trim() || null].filter(Boolean).join(", ") ||
      "—";

    candidates.push({
      workerId: candidateId,
      name: workerDisplayName({
        first_name: employment.first_name,
        last_name: employment.last_name,
      }),
      email: employment.email?.trim() || linked?.email?.trim() || null,
      jobRole: employment.job_role?.trim() || linked?.job_role?.trim() || null,
      status: employment.status?.trim() || linked?.status?.trim() || null,
      location,
      hasLinkedAccount: Boolean(userId),
    });
  }

  logFacilityTenantDebug("load-assignable-candidates", {
    tenantId,
    facilityId,
    candidateCount: candidates.length,
    assignableWithAccount: candidates.filter((item) => item.hasLinkedAccount).length,
  });

  return candidates;
}

export function filterFacilitiesBySearch(
  facilities: FacilityManagementItem[],
  query: string
): FacilityManagementItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return facilities;

  return facilities.filter((facility) => {
    const haystack = [facility.name, facility.address, facility.facilityType, facility.phone, facility.clientName]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}
