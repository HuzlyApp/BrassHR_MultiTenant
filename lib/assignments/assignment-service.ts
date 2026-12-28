import type { SupabaseClient } from "@supabase/supabase-js";
import { FacilityValidationError } from "@/lib/facilities/errors";
import { ensureSmbCompanyClient } from "@/lib/facilities/facility-service";
import { loadFacilityDepartments } from "@/lib/facilities/location-service";
import { normalizeLocationStatus } from "@/lib/facilities/location-fields";
import { isSmbTenant } from "@/lib/tenant/smb-gating";
import {
  addIsoDays,
  DEFAULT_BECOMING_AVAILABLE_WINDOW_DAYS,
  deriveAssignmentDisplayStatus,
  diffIsoDays,
  todayEasternIso,
} from "./status";
import type {
  AssignmentClientOption,
  AssignmentCounts,
  AssignmentLocationDepartmentOption,
  AssignmentLocationOption,
  AssignmentRecord,
  AssignmentsListResponse,
  AssignmentWorkerOption,
  BecomingAvailableWorker,
  CreateAssignmentInput,
  UpdateAssignmentInput,
} from "./types";

type AssignmentDbRow = {
  id: string;
  shift_id: string;
  worker_id: string;
  status: string;
  assigned_at: string;
  facility_id: string | null;
  client_id: string | null;
  job_role: string | null;
  pay_rate: number | null;
  bill_rate: number | null;
  start_date: string | null;
  end_date: string | null;
  department_id?: string | null;
  shift_pattern?: string | null;
  source?: string | null;
  notes?: string | null;
};

type ShiftDbRow = {
  id: string;
  title: string | null;
  description: string | null;
  facility_id: string | null;
  client_id: string | null;
  department_id: string | null;
  start_date: string | null;
  end_date: string | null;
};

type FacilityDbRow = {
  id: string;
  client_id: string | null;
  name: string | null;
  address: string | null;
  archived_at: string | null;
  location_status?: string | null;
};

type ClientDbRow = {
  id: string;
  company_name: string | null;
  archived_at: string | null;
};

type DepartmentDbRow = {
  id: string;
  name: string | null;
  is_active: boolean;
};

type EmploymentWorkerDbRow = {
  id: string;
  candidate_id: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  job_role: string | null;
  primary_position: string | null;
  status: string | null;
  archived_at: string | null;
};

type CandidateWorkerDbRow = {
  id: string;
  user_id: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  job_role: string | null;
  primary_position: string | null;
};

type WorkerCredentialDbRow = {
  worker_id: string;
  license_name: string | null;
  status: string | null;
  expiry_date: string | null;
};

const EXTENDED_META_PREFIX = "[BrassHR Assignment]";

function isMissingColumnError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "42703" ||
    error.code === "PGRST204" ||
    /column .* does not exist|schema cache/i.test(error.message ?? "")
  );
}

function encodeFallbackShiftDescription(input: {
  shiftPattern?: string | null;
  source?: string | null;
  notes?: string | null;
}): string {
  const parts: string[] = [];
  if (input.shiftPattern?.trim()) parts.push(`Pattern: ${input.shiftPattern.trim()}`);
  if (input.source?.trim()) parts.push(`Source: ${input.source.trim()}`);
  if (input.notes?.trim()) parts.push(`Notes: ${input.notes.trim()}`);
  return parts.length ? `${EXTENDED_META_PREFIX} ${parts.join(" | ")}` : "Placement assignment";
}

function decodeFallbackShiftDescription(description: string | null | undefined): {
  shiftPattern: string | null;
  source: string | null;
  notes: string | null;
} {
  const text = (description ?? "").trim();
  if (!text.startsWith(EXTENDED_META_PREFIX)) {
    return { shiftPattern: null, source: null, notes: null };
  }
  const rest = text.slice(EXTENDED_META_PREFIX.length).trim();
  let shiftPattern: string | null = null;
  let source: string | null = null;
  let notes: string | null = null;
  for (const part of rest.split("|")) {
    const trimmed = part.trim();
    if (trimmed.startsWith("Pattern:")) shiftPattern = trimmed.slice("Pattern:".length).trim() || null;
    else if (trimmed.startsWith("Source:")) source = trimmed.slice("Source:".length).trim() || null;
    else if (trimmed.startsWith("Notes:")) notes = trimmed.slice("Notes:".length).trim() || null;
  }
  return { shiftPattern, source, notes };
}

function extractCityFromAddress(address: string | null | undefined): string | null {
  const raw = (address ?? "").trim();
  if (!raw) return null;
  const parts = raw.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return parts.slice(-2).join(", ");
  }
  return raw;
}

function formatFullName(first: string | null | undefined, last: string | null | undefined): string {
  const full = `${first ?? ""} ${last ?? ""}`.trim();
  return full || "Unnamed worker";
}

async function selectAssignmentsWithFallback(
  supabase: SupabaseClient,
  tenantId: string
): Promise<AssignmentDbRow[]> {
  const extendedCols =
    "id, shift_id, worker_id, status, assigned_at, facility_id, client_id, job_role, pay_rate, bill_rate, start_date, end_date, department_id, shift_pattern, source, notes";
  const baseCols =
    "id, shift_id, worker_id, status, assigned_at, facility_id, client_id, job_role, pay_rate, bill_rate, start_date, end_date";

  const first = await supabase
    .from("worker_shift_assignments")
    .select(extendedCols)
    .eq("tenant_id", tenantId)
    .order("assigned_at", { ascending: false })
    .limit(1000);

  if (!first.error) {
    return (first.data ?? []) as AssignmentDbRow[];
  }
  if (!isMissingColumnError(first.error)) {
    throw first.error;
  }

  const fallback = await supabase
    .from("worker_shift_assignments")
    .select(baseCols)
    .eq("tenant_id", tenantId)
    .order("assigned_at", { ascending: false })
    .limit(1000);
  if (fallback.error) throw fallback.error;
  return (fallback.data ?? []) as AssignmentDbRow[];
}

async function selectFacilitiesWithFallback(
  supabase: SupabaseClient,
  tenantId: string
): Promise<FacilityDbRow[]> {
  const withStatus = await supabase
    .from("facility")
    .select("id, client_id, name, address, archived_at, location_status")
    .eq("tenant_id", tenantId)
    .order("name", { ascending: true });

  if (!withStatus.error) {
    return (withStatus.data ?? []) as FacilityDbRow[];
  }
  if (!isMissingColumnError(withStatus.error)) {
    throw withStatus.error;
  }

  const fallback = await supabase
    .from("facility")
    .select("id, client_id, name, address, archived_at")
    .eq("tenant_id", tenantId)
    .order("name", { ascending: true });
  if (fallback.error) throw fallback.error;
  return (fallback.data ?? []) as FacilityDbRow[];
}

export async function listTenantAssignments(
  supabase: SupabaseClient,
  tenantId: string
): Promise<AssignmentsListResponse> {
  const today = todayEasternIso();
  // Start each dependent read as soon as its own inputs are available.
  // Edition is display metadata, not an authorization gate; tenant access is
  // resolved by the caller and every database read retains its tenant filter.
  const assignmentsPromise = selectAssignmentsWithFallback(supabase, tenantId);
  const facilitiesPromise = selectFacilitiesWithFallback(supabase, tenantId);
  const shiftsPromise = assignmentsPromise.then(async (rows): Promise<ShiftDbRow[]> => {
    const shiftIds = [...new Set(rows.map((row) => row.shift_id).filter(Boolean))];
    if (shiftIds.length === 0) return [];
    const { data, error } = await supabase
      .from("shifts")
      .select("id, title, description, facility_id, client_id, department_id, start_date, end_date")
      .eq("tenant_id", tenantId)
      .in("id", shiftIds);
    if (error) throw error;
    return (data ?? []) as ShiftDbRow[];
  });
  const locationDepartmentsPromise = facilitiesPromise.then((rows) =>
    loadFacilityDepartments(supabase, tenantId, rows.filter((row) => !row.archived_at).map((row) => row.id))
  );

  const [
    smb,
    rawAssignments,
    facilityRows,
    clientRes,
    departmentRes,
    employmentRes,
    candidateRes,
    credentialRes,
    shiftRows,
    departmentsByFacility,
  ] = await Promise.all([
    isSmbTenant(supabase, tenantId).catch(() => false),
    assignmentsPromise,
    facilitiesPromise,
    supabase
      .from("clients")
      .select("id, company_name, archived_at")
      .eq("tenant_id", tenantId)
      .order("company_name", { ascending: true }),
    supabase
      .from("departments")
      .select("id, name, is_active")
      .eq("tenant_id", tenantId)
      .order("name", { ascending: true }),
    supabase
      .from("workers")
      .select("id, candidate_id, first_name, last_name, email, job_role, primary_position, status, archived_at")
      .eq("tenant_id", tenantId)
      .eq("conversion_status", "converted")
      .is("archived_at", null)
      .order("first_name", { ascending: true })
      .order("last_name", { ascending: true })
      .limit(1000),
    supabase
      .from("worker")
      .select("id, user_id, first_name, last_name, email, job_role, primary_position")
      .eq("tenant_id", tenantId)
      .limit(1500),
    supabase
      .from("worker_credentials")
      .select("worker_id, license_name, status, expiry_date")
      .eq("tenant_id", tenantId)
      .limit(2000),
    shiftsPromise,
    locationDepartmentsPromise,
  ]);
  const edition = smb ? "smb" : "staffing";

  if (clientRes.error) throw clientRes.error;
  if (departmentRes.error) throw departmentRes.error;
  if (employmentRes.error) throw employmentRes.error;
  if (candidateRes.error) throw candidateRes.error;
  // worker_credentials might be empty or restricted, ignore only missing table gracefully
  if (credentialRes.error && !/does not exist|schema cache/i.test(credentialRes.error.message ?? "")) {
    throw credentialRes.error;
  }

  const clients = (clientRes.data ?? []) as ClientDbRow[];
  const departments = (departmentRes.data ?? []) as DepartmentDbRow[];
  const employmentWorkers = (employmentRes.data ?? []) as EmploymentWorkerDbRow[];
  const candidateWorkers = (candidateRes.data ?? []) as CandidateWorkerDbRow[];
  const credentials = (credentialRes.data ?? []) as WorkerCredentialDbRow[];

  const shiftById = new Map(shiftRows.map((shift) => [shift.id, shift]));

  const clientById = new Map(clients.map((c) => [c.id, c]));
  const facilityById = new Map(facilityRows.map((f) => [f.id, f]));
  const deptById = new Map(departments.map((d) => [d.id, d]));
  const deptIdByLowerName = new Map(
    departments.map((d) => [(d.name ?? "").trim().toLowerCase(), d.id])
  );

  // Map both worker.id and worker.user_id to candidate & employment records
  const candidateByKey = new Map<string, CandidateWorkerDbRow>();
  for (const w of candidateWorkers) {
    candidateByKey.set(w.id, w);
    if (w.user_id) candidateByKey.set(w.user_id, w);
  }
  const employmentByCandidateId = new Map<string, EmploymentWorkerDbRow>();
  for (const ew of employmentWorkers) {
    if (ew.candidate_id) employmentByCandidateId.set(ew.candidate_id, ew);
  }

  const activeFacilities = facilityRows.filter((f) => !f.archived_at);

  // Build AssignmentRecord[]
  const assignments: AssignmentRecord[] = [];
  for (const row of rawAssignments) {
    const shift = shiftById.get(row.shift_id);
    const facilityId = row.facility_id ?? shift?.facility_id ?? "";
    if (!facilityId) continue;

    const facility = facilityById.get(facilityId);
    const clientId = smb ? null : (row.client_id ?? shift?.client_id ?? facility?.client_id ?? null);
    const client = clientId ? clientById.get(clientId) : undefined;
    const departmentId = row.department_id ?? shift?.department_id ?? null;
    const department = departmentId ? deptById.get(departmentId) : undefined;

    const candidate = candidateByKey.get(row.worker_id);
    const resolvedWorkerId = candidate?.id ?? row.worker_id;
    const employment = employmentByCandidateId.get(resolvedWorkerId);

    const workerName = employment
      ? formatFullName(employment.first_name, employment.last_name)
      : candidate
        ? formatFullName(candidate.first_name, candidate.last_name)
        : "Worker";
    const workerEmail = employment?.email?.trim() || candidate?.email?.trim() || null;
    const workerJobRole =
      employment?.primary_position?.trim() ||
      employment?.job_role?.trim() ||
      candidate?.primary_position?.trim() ||
      candidate?.job_role?.trim() ||
      null;

    const fallbackMeta = decodeFallbackShiftDescription(shift?.description);
    const position = row.job_role?.trim() || workerJobRole || null;
    const startDate = row.start_date ?? shift?.start_date ?? null;
    const endDate = row.end_date ?? shift?.end_date ?? null;

    const displayStatus = deriveAssignmentDisplayStatus({
      rawStatus: row.status,
      startDate,
      endDate,
      todayIso: today,
    });

    const daysUntilEnd = endDate ? diffIsoDays(today, endDate) : null;
    const daysUntilStart = startDate ? diffIsoDays(today, startDate) : null;

    assignments.push({
      id: row.id,
      shiftId: row.shift_id,
      workerId: resolvedWorkerId,
      employmentWorkerId: employment?.id ?? null,
      workerName,
      workerEmail,
      workerJobRole,
      clientId,
      clientName: client?.company_name?.trim() || null,
      facilityId,
      facilityName: facility?.name?.trim() || "Unknown Location",
      facilityCity: extractCityFromAddress(facility?.address),
      departmentId,
      departmentName: department?.name?.trim() || null,
      position,
      startDate,
      endDate,
      shiftPattern: row.shift_pattern?.trim() || fallbackMeta.shiftPattern,
      source:
        row.source?.trim() ||
        fallbackMeta.source ||
        (smb ? "Hire" : "Placement"),
      payRate: row.pay_rate ?? null,
      billRate: smb ? null : (row.bill_rate ?? null),
      notes: row.notes?.trim() || fallbackMeta.notes,
      rawStatus: row.status,
      displayStatus,
      daysUntilEnd,
      daysUntilStart,
      assignedAt: row.assigned_at,
    });
  }

  // Compute counts & becoming available list
  const becomingAvailable: BecomingAvailableWorker[] = [];
  const counts: AssignmentCounts = {
    all: assignments.length,
    active: 0,
    startingSoon: 0,
    endingSoon: 0,
    ended: 0,
    becomingAvailable: 0,
  };

  for (const a of assignments) {
    if (a.displayStatus === "Active") counts.active += 1;
    else if (a.displayStatus === "Starting soon") counts.startingSoon += 1;
    else if (a.displayStatus === "Ending soon") {
      counts.endingSoon += 1;
      if (a.endDate && a.daysUntilEnd !== null && a.daysUntilEnd >= 0 && a.daysUntilEnd <= DEFAULT_BECOMING_AVAILABLE_WINDOW_DAYS) {
        becomingAvailable.push({
          workerId: a.workerId,
          employmentWorkerId: a.employmentWorkerId,
          workerName: a.workerName,
          position: a.position,
          assignmentId: a.id,
          clientId: a.clientId,
          clientName: a.clientName,
          facilityId: a.facilityId,
          facilityName: a.facilityName,
          departmentId: a.departmentId,
          departmentName: a.departmentName,
          endDate: a.endDate,
          daysRemaining: a.daysUntilEnd,
        });
      }
    } else if (a.displayStatus === "Ended") counts.ended += 1;
  }

  becomingAvailable.sort((a, b) => a.daysRemaining - b.daysRemaining);
  counts.becomingAvailable = becomingAvailable.length;

  // Build metadata for cascading dropdowns
  const activeClients = clients.filter((c) => !c.archived_at);
  const activeClientIds = new Set(activeClients.map((c) => c.id));

  const locations: AssignmentLocationOption[] = activeFacilities
    .filter((f) => smb || !f.client_id || activeClientIds.has(f.client_id))
    .map((f) => {
      const configuredDepts = departmentsByFacility.get(f.id) ?? [];
      const deptOptions: AssignmentLocationDepartmentOption[] = configuredDepts.map((d) => ({
        departmentId: deptIdByLowerName.get(d.name.trim().toLowerCase()) ?? null,
        name: d.name,
        positions: d.positions,
      }));
      const status = normalizeLocationStatus(f.location_status, f.archived_at);
      return {
        id: f.id,
        name: f.name?.trim() || "Unnamed location",
        clientId: smb ? null : f.client_id,
        clientName: smb ? null : (f.client_id ? clientById.get(f.client_id)?.company_name?.trim() || null : null),
        address: f.address?.trim() || null,
        status,
        departments: deptOptions,
      };
    });

  const locationCountByClient = new Map<string, number>();
  for (const loc of locations) {
    if (loc.clientId && loc.status === "active") {
      locationCountByClient.set(loc.clientId, (locationCountByClient.get(loc.clientId) ?? 0) + 1);
    }
  }

  const clientOptions: AssignmentClientOption[] = smb
    ? []
    : activeClients.map((c) => ({
        id: c.id,
        name: c.company_name?.trim() || "Client organization",
        locationCount: locationCountByClient.get(c.id) ?? 0,
      }));

  // Distinct positions across assignments, configured facility_departments, and worker primary roles
  const positionSet = new Set<string>();
  for (const a of assignments) if (a.position) positionSet.add(a.position);
  for (const loc of locations) {
    for (const d of loc.departments) {
      for (const p of d.positions) positionSet.add(p);
    }
  }
  for (const ew of employmentWorkers) {
    const pos = ew.primary_position?.trim() || ew.job_role?.trim();
    if (pos) positionSet.add(pos);
  }
  const positions = [...positionSet].sort((a, b) => a.localeCompare(b));

  // Missing/expired credentials by worker_id (candidate id)
  const missingCredsByWorker = new Map<string, string[]>();
  for (const cred of credentials) {
    const st = (cred.status ?? "").trim().toLowerCase();
    const expired = cred.expiry_date ? cred.expiry_date.slice(0, 10) < today : false;
    if (expired || (st && st !== "approved" && st !== "verified" && st !== "valid")) {
      const name = cred.license_name?.trim();
      if (name) {
        const list = missingCredsByWorker.get(cred.worker_id) ?? [];
        if (!list.includes(name)) list.push(name);
        missingCredsByWorker.set(cred.worker_id, list);
      }
    }
  }

  // Worker options with live availability from active/upcoming assignments
  const activeAssignmentsByWorker = new Map<string, AssignmentRecord[]>();
  for (const a of assignments) {
    if (a.displayStatus === "Ended") continue;
    const list = activeAssignmentsByWorker.get(a.workerId) ?? [];
    list.push(a);
    activeAssignmentsByWorker.set(a.workerId, list);
  }

  const workers: AssignmentWorkerOption[] = employmentWorkers
    .filter((ew) => Boolean(ew.candidate_id))
    .map((ew) => {
      const workerId = String(ew.candidate_id);
      const currentAssignments = activeAssignmentsByWorker.get(workerId) ?? [];
      const ongoing = currentAssignments.find((a) => !a.endDate);
      const dated = currentAssignments
        .filter((a) => Boolean(a.endDate))
        .sort((a, b) => String(b.endDate).localeCompare(String(a.endDate)));
      const latestDated = dated[0] ?? null;
      const primaryActive = ongoing ?? latestDated ?? currentAssignments[0] ?? null;

      let availableFrom: string | null = null;
      if (latestDated?.endDate && latestDated.endDate >= today) {
        availableFrom = addIsoDays(latestDated.endDate, 1);
      }

      const missingNames = missingCredsByWorker.get(workerId) ?? [];
      return {
        workerId,
        employmentWorkerId: ew.id,
        name: formatFullName(ew.first_name, ew.last_name),
        email: ew.email?.trim() || null,
        primaryPosition: ew.primary_position?.trim() || ew.job_role?.trim() || null,
        availableFrom,
        hasOngoingAssignment: Boolean(ongoing),
        activeAssignmentFacilityName: primaryActive?.facilityName ?? null,
        activeAssignmentEndDate: primaryActive?.endDate ?? null,
        activeAssignmentId: primaryActive?.id ?? null,
        missingCredentialsCount: missingNames.length,
        missingCredentialNames: missingNames,
      };
    });

  return {
    edition,
    today,
    assignments,
    counts,
    becomingAvailable,
    metadata: {
      clients: clientOptions,
      locations,
      departments: departments
        .filter((d) => d.is_active && d.name?.trim())
        .map((d) => ({ id: d.id, name: d.name!.trim() })),
      positions,
      workers,
    },
  };
}

async function resolveDepartmentId(
  supabase: SupabaseClient,
  tenantId: string,
  departmentId: string | null | undefined,
  departmentName: string | null | undefined
): Promise<string | null> {
  if (departmentId) {
    const { data, error } = await supabase
      .from("departments")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("id", departmentId)
      .maybeSingle();
    if (error) throw error;
    if (!data?.id) throw new FacilityValidationError("Selected department was not found.", 404);
    return String(data.id);
  }
  const cleanName = departmentName?.trim();
  if (!cleanName) return null;

  const { data: existing, error: lookupError } = await supabase
    .from("departments")
    .select("id, name")
    .eq("tenant_id", tenantId);
  if (lookupError) throw lookupError;
  const match = (existing ?? []).find(
    (d) => String(d.name ?? "").trim().toLowerCase() === cleanName.toLowerCase()
  );
  if (match?.id) return String(match.id);

  const { data: created, error: createError } = await supabase
    .from("departments")
    .insert({ tenant_id: tenantId, name: cleanName, is_active: true })
    .select("id")
    .single();
  if (createError) throw createError;
  return String(created.id);
}

export async function createTenantAssignments(
  supabase: SupabaseClient,
  tenantId: string,
  input: CreateAssignmentInput
): Promise<{
  assignmentId: string;
  shiftId: string;
  createdCount: number;
  assignments: Array<{ workerId: string; assignmentId: string; shiftId: string }>;
}> {
  const smb = await isSmbTenant(supabase, tenantId).catch(() => false);
  const workerIds = Array.from(
    new Set([
      ...(input.workerId?.trim() ? [input.workerId.trim()] : []),
      ...(Array.isArray(input.workerIds)
        ? input.workerIds.map((id) => id.trim()).filter(Boolean)
        : []),
    ])
  );
  if (workerIds.length === 0) {
    throw new FacilityValidationError("Select at least one worker.", 422);
  }

  // 1. Validate converted workers in tenant
  const { data: employmentWorkers, error: ewError } = await supabase
    .from("workers")
    .select("id, candidate_id, primary_position, job_role")
    .eq("tenant_id", tenantId)
    .in("candidate_id", workerIds)
    .eq("conversion_status", "converted")
    .is("archived_at", null);
  if (ewError) throw ewError;
  const workerRoleByCandidateId = new Map<string, string>();
  const convertedSet = new Set<string>();
  for (const w of (employmentWorkers ?? []) as Array<{
    id: string;
    candidate_id: string | null;
    primary_position: string | null;
    job_role: string | null;
  }>) {
    if (!w.candidate_id) continue;
    convertedSet.add(w.candidate_id);
    const role = w.primary_position?.trim() || w.job_role?.trim() || "";
    if (role) workerRoleByCandidateId.set(w.candidate_id, role);
  }
  if (workerIds.some((id) => !convertedSet.has(id))) {
    throw new FacilityValidationError(
      "Every selected worker must be converted and active in People → Workers before creating an assignment.",
      409
    );
  }

  // 2. Validate active facility in tenant
  const { data: facility, error: facError } = await supabase
    .from("facility")
    .select("id, client_id, name, address, archived_at")
    .eq("tenant_id", tenantId)
    .eq("id", input.facilityId)
    .is("archived_at", null)
    .maybeSingle();
  if (facError) throw facError;
  if (!facility?.id) {
    throw new FacilityValidationError("Selected location was not found or is archived.", 404);
  }

  // 3. Resolve client ID (Staffing validates match; SMB resolves company client if needed)
  let resolvedClientId = facility.client_id ? String(facility.client_id) : null;
  if (!smb) {
    if (input.clientId && resolvedClientId && input.clientId !== resolvedClientId) {
      throw new FacilityValidationError("Selected location does not belong to the selected client.", 422);
    }
    if (!resolvedClientId && input.clientId) {
      resolvedClientId = input.clientId;
    }
    if (resolvedClientId) {
      const { data: clientRow, error: clErr } = await supabase
        .from("clients")
        .select("id")
        .eq("tenant_id", tenantId)
        .eq("id", resolvedClientId)
        .is("archived_at", null)
        .maybeSingle();
      if (clErr) throw clErr;
      if (!clientRow?.id) {
        throw new FacilityValidationError("Selected client organization is archived or not found.", 404);
      }
    }
  } else if (!resolvedClientId) {
    resolvedClientId = await ensureSmbCompanyClient(supabase, tenantId);
  }

  // 4. Service area enforcement (same as assignFacilityToWorker)
  const { locationFromFreeText } = await import("@/lib/service-area/normalize");
  const { evaluateServiceAreaWithDb } = await import("@/lib/service-area/db");
  const { serviceAreaMessage } = await import("@/lib/service-area/copy");
  const { ServiceAreaDeniedError } = await import("@/lib/service-area/errors");
  const { fieldForDecision } = await import("@/lib/service-area/evaluate");
  const parsedAddr = locationFromFreeText(facility.address);
  const decision = await evaluateServiceAreaWithDb(supabase, {
    tenantId,
    action: "update_worker_site",
    location: {
      country: "US",
      city: parsedAddr.city,
      state: parsedAddr.state,
      postalCode: parsedAddr.postalCode,
      locationType: "onsite",
    },
  });
  if (!decision.allowed) {
    throw new ServiceAreaDeniedError({
      code: decision.reasonCode,
      messageKey: decision.messageKey,
      field: fieldForDecision("update_worker_site", decision),
      publicMessage: serviceAreaMessage(decision.messageKey),
    });
  }

  // 5. Resolve department (optional)
  const resolvedDeptId = await resolveDepartmentId(
    supabase,
    tenantId,
    input.departmentId,
    input.departmentName
  );

  // 6. Optionally end previous active assignments when redeploying
  const endPrevIds = Array.from(
    new Set([
      ...(input.endPreviousAssignmentId ? [input.endPreviousAssignmentId] : []),
      ...(input.endPreviousAssignmentIds ?? []),
    ])
  );
  for (const prevId of endPrevIds) {
    await updateTenantAssignment(supabase, tenantId, prevId, {
      action: "end_today",
    });
  }

  // 7. Create dedicated placement shift + assignment rows for each selected worker
  const explicitPosition = input.position?.trim() || null;
  const resolvedSource = input.source?.trim() || (smb ? "Hire" : "Placement");
  const shiftDescription = encodeFallbackShiftDescription({
    shiftPattern: input.shiftPattern,
    source: resolvedSource,
    notes: input.notes,
  });

  const created: Array<{ workerId: string; assignmentId: string; shiftId: string }> = [];
  for (const targetWorkerId of workerIds) {
    const position = explicitPosition || workerRoleByCandidateId.get(targetWorkerId) || null;
    const shiftTitle = position
      ? `${position} - ${facility.name?.trim() || "Location"}`
      : facility.name?.trim() || "Location Assignment";
    const { data: createdShift, error: shiftErr } = await supabase
      .from("shifts")
      .insert({
        tenant_id: tenantId,
        client_id: resolvedClientId,
        facility_id: facility.id,
        department_id: resolvedDeptId,
        is_internal: smb,
        title: shiftTitle,
        description: shiftDescription,
      })
      .select("id")
      .single();
    if (shiftErr) throw shiftErr;

    const shiftId = String(createdShift.id);
    const basePayload = {
      tenant_id: tenantId,
      shift_id: shiftId,
      worker_id: targetWorkerId,
      status: "confirmed",
      facility_id: facility.id,
      client_id: resolvedClientId,
      job_role: position,
      start_date: input.startDate,
      end_date: input.endDate || null,
      pay_rate: input.payRate ?? null,
      bill_rate: smb ? null : (input.billRate ?? null),
    };

    const extendedPayload = {
      ...basePayload,
      department_id: resolvedDeptId,
      shift_pattern: input.shiftPattern?.trim() || null,
      source: resolvedSource,
      notes: input.notes?.trim() || null,
    };

    let createdAsg = await supabase
      .from("worker_shift_assignments")
      .insert(extendedPayload)
      .select("id")
      .single();

    if (createdAsg.error && isMissingColumnError(createdAsg.error)) {
      createdAsg = await supabase
        .from("worker_shift_assignments")
        .insert(basePayload)
        .select("id")
        .single();
    }

    if (createdAsg.error) {
      await supabase.from("shifts").delete().eq("tenant_id", tenantId).eq("id", shiftId);
      throw createdAsg.error;
    }

    created.push({
      workerId: targetWorkerId,
      assignmentId: String(createdAsg.data.id),
      shiftId,
    });
  }

  return {
    assignmentId: created[0].assignmentId,
    shiftId: created[0].shiftId,
    createdCount: created.length,
    assignments: created,
  };
}

export async function createTenantAssignment(
  supabase: SupabaseClient,
  tenantId: string,
  input: CreateAssignmentInput
): Promise<{ assignmentId: string; shiftId: string }> {
  const res = await createTenantAssignments(supabase, tenantId, input);
  return { assignmentId: res.assignmentId, shiftId: res.shiftId };
}

export async function updateTenantAssignment(
  supabase: SupabaseClient,
  tenantId: string,
  assignmentId: string,
  input: UpdateAssignmentInput
): Promise<{ id: string; status: string; endDate: string | null }> {
  const { data: existing, error: fetchErr } = await supabase
    .from("worker_shift_assignments")
    .select("id, shift_id, status, start_date, end_date")
    .eq("tenant_id", tenantId)
    .eq("id", assignmentId)
    .maybeSingle();
  if (fetchErr) throw fetchErr;
  if (!existing?.id) {
    throw new FacilityValidationError("Assignment not found.", 404);
  }

  const today = todayEasternIso();
  const smb = await isSmbTenant(supabase, tenantId).catch(() => false);

  if (input.action === "extend") {
    if (existing.start_date && input.endDate < existing.start_date) {
      throw new FacilityValidationError("Extended end date cannot be before the assignment start date.", 422);
    }
    const { data, error } = await supabase
      .from("worker_shift_assignments")
      .update({ end_date: input.endDate })
      .eq("tenant_id", tenantId)
      .eq("id", assignmentId)
      .select("id, status, end_date")
      .single();
    if (error) throw error;
    return { id: String(data.id), status: String(data.status), endDate: data.end_date ?? null };
  }

  if (input.action === "end_today" || input.action === "cancel") {
    const targetEnd = input.action === "end_today" ? today : existing.end_date;
    let res = await supabase
      .from("worker_shift_assignments")
      .update({
        status: input.action === "end_today" ? "ended" : "cancelled",
        ...(targetEnd ? { end_date: targetEnd } : {}),
      })
      .eq("tenant_id", tenantId)
      .eq("id", assignmentId)
      .select("id, status, end_date")
      .single();

    // Fallback if DB has a legacy status CHECK constraint that disallows 'ended'
    if (res.error && res.error.code === "23514" && input.action === "end_today") {
      res = await supabase
        .from("worker_shift_assignments")
        .update({
          status: "cancelled",
          end_date: today,
        })
        .eq("tenant_id", tenantId)
        .eq("id", assignmentId)
        .select("id, status, end_date")
        .single();
    }

    if (res.error) throw res.error;
    return { id: String(res.data.id), status: String(res.data.status), endDate: res.data.end_date ?? null };
  }

  // action === "update"
  const resolvedDeptId =
    input.departmentId !== undefined || input.departmentName !== undefined
      ? await resolveDepartmentId(supabase, tenantId, input.departmentId, input.departmentName)
      : undefined;

  const basePatch: Record<string, unknown> = {};
  if (input.position !== undefined) basePatch.job_role = input.position.trim();
  if (input.startDate !== undefined) basePatch.start_date = input.startDate;
  if (input.endDate !== undefined) basePatch.end_date = input.endDate;
  if (input.payRate !== undefined) basePatch.pay_rate = input.payRate;
  if (input.billRate !== undefined) basePatch.bill_rate = smb ? null : input.billRate;

  const extendedPatch: Record<string, unknown> = { ...basePatch };
  if (resolvedDeptId !== undefined) extendedPatch.department_id = resolvedDeptId;
  if (input.shiftPattern !== undefined) extendedPatch.shift_pattern = input.shiftPattern?.trim() || null;
  if (input.source !== undefined) extendedPatch.source = input.source?.trim() || null;
  if (input.notes !== undefined) extendedPatch.notes = input.notes?.trim() || null;

  if (resolvedDeptId !== undefined || input.shiftPattern !== undefined || input.source !== undefined || input.notes !== undefined) {
    const shiftPatch: Record<string, unknown> = {};
    if (resolvedDeptId !== undefined) shiftPatch.department_id = resolvedDeptId;
    if (input.shiftPattern !== undefined || input.source !== undefined || input.notes !== undefined) {
      shiftPatch.description = encodeFallbackShiftDescription({
        shiftPattern: input.shiftPattern,
        source: input.source,
        notes: input.notes,
      });
    }
    if (Object.keys(shiftPatch).length > 0 && existing.shift_id) {
      await supabase
        .from("shifts")
        .update(shiftPatch)
        .eq("tenant_id", tenantId)
        .eq("id", existing.shift_id);
    }
  }

  if (Object.keys(extendedPatch).length === 0) {
    return { id: String(existing.id), status: String(existing.status), endDate: existing.end_date ?? null };
  }

  let updated = await supabase
    .from("worker_shift_assignments")
    .update(extendedPatch)
    .eq("tenant_id", tenantId)
    .eq("id", assignmentId)
    .select("id, status, end_date")
    .single();

  if (updated.error && isMissingColumnError(updated.error)) {
    if (Object.keys(basePatch).length === 0) {
      return { id: String(existing.id), status: String(existing.status), endDate: existing.end_date ?? null };
    }
    updated = await supabase
      .from("worker_shift_assignments")
      .update(basePatch)
      .eq("tenant_id", tenantId)
      .eq("id", assignmentId)
      .select("id, status, end_date")
      .single();
  }

  if (updated.error) throw updated.error;
  return {
    id: String(updated.data.id),
    status: String(updated.data.status),
    endDate: updated.data.end_date ?? null,
  };
}
