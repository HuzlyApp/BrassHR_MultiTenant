import type { SupabaseClient } from "@supabase/supabase-js";
import {
  addEasternDays,
  easternDateString,
  easternWallClockToDate,
  startOfEasternWeek,
} from "@/lib/datetime/eastern";
import { queryInChunks } from "@/lib/supabase/chunked-in-query";
import {
  getApplicationAppliedJobsByWorker,
  type WorkerAppliedJob,
} from "@/lib/workers/worker-application-job-titles";
import { isSmbTenant } from "@/lib/tenant/smb-gating";
import {
  addDaysToIsoDate,
  EmployeeScheduleConflictError,
  formatEmployeeShiftOverlapMessage,
  parseEmployeeScheduleShiftExtras,
  parseEmployeeScheduleShiftInput,
  shiftIntervalMinutes,
  shiftsOverlap,
  type CreateEmployeeScheduleShiftInput,
  type EmployeeScheduleEmployee,
  type EmployeeScheduleShift,
  type EmployeeScheduleWeekResponse,
  type ParsedEmployeeScheduleShift,
  type ScheduleWeeklyBudget,
  type ScheduleWorkerAvailability,
  type ShiftRepeatRule,
  type ShiftStatus,
} from "./employee-schedule";
import {
  evaluateWorkerEligibilityForShift,
  loadTenantSchedulingEligibilityData,
  recordCredentialOverrideAudit,
} from "./eligibility-service";
import {
  loadOpenShiftMetadataForShifts,
  loadTenantFacilityDepartments,
} from "./open-shifts-loader";
import { defaultAvailabilityDays } from "./schedule-availability";
import {
  parseQuickAddBatchInput,
  QuickAddValidationError,
  type QuickAddBatchInput,
} from "./quick-add";
import { SchedulingError } from "./v1-contract";
import { loadTenantSchedulingRules } from "./scheduling-rules";
import {
  resolveScopedWorkerIds,
  type ScheduleLocationScope,
} from "./schedule-manager-scope";

type WorkerRow = {
  id: string;
  candidate_id?: string | null;
  location?: string | null;
  status?: string | null;
  first_name: string | null;
  last_name: string | null;
  job_role: string | null;
  source_job_application_id?: string | null;
  application_snapshot?: Record<string, unknown> | null;
  max_hours_per_week?: number | string | null;
  reliability_score?: number | null;
  attendance_score?: number | null;
  primary_position?: string | null;
};

function jobIdFromSnapshot(snapshot: Record<string, unknown> | null | undefined): string | null {
  if (!snapshot || typeof snapshot !== "object") return null;
  const candidates = [
    snapshot.jobRequisitionId,
    snapshot.job_requisition_id,
    snapshot.job_id,
    snapshot.jobId,
  ];
  for (const value of candidates) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

type ShiftRow = {
  id: string;
  worker_id: string | null;
  facility_id: string | null;
  department_id: string | null;
  work_date: string;
  start_time: string;
  end_time: string;
  title: string;
  rate_per_hour: number | string | null;
  notes: string | null;
  status?: ShiftStatus | null;
  confirmation_requested_at?: string | null;
  confirmed_at?: string | null;
  callout_by?: string | null;
  callout_at?: string | null;
  callout_reason?: string | null;
  tags?: string[] | null;
  tasks?: string[] | null;
  color?: string | null;
  unpaid_break_minutes?: number | null;
  repeat_rule?: ShiftRepeatRule | null;
  repeat_days?: number[] | null;
  repeat_weeks?: number | null;
  bill_rate_per_hour?: number | string | null;
  is_published?: boolean | null;
  is_dirty?: boolean | null;
  group_id?: string | null;
  series_id?: string | null;
  timezone?: string | null;
  version?: number | null;
  credential_override?: boolean | null;
  credential_override_reason?: string | null;
};

const SHIFT_SELECT_BASE =
  "id,worker_id,facility_id,department_id,work_date,start_time,end_time,title,rate_per_hour,notes,status,confirmation_requested_at,confirmed_at,callout_by,callout_at,callout_reason,tags,unpaid_break_minutes,repeat_rule,repeat_days,repeat_weeks,bill_rate_per_hour,is_published,is_dirty,group_id,series_id,timezone,version";
const SHIFT_SELECT_CHECKLIST = `${SHIFT_SELECT_BASE},tasks,color`;
const SHIFT_SELECT_COLUMNS = `${SHIFT_SELECT_CHECKLIST},credential_override,credential_override_reason`;

type NamedRow = {
  id: string;
  name: string | null;
};

/** Shared employee block query for the legacy week grid and v1 range API. */
export function tenantEmployeeShiftQuery(
  supabase: SupabaseClient,
  tenantId: string,
  startDate: string,
  endDate: string,
  publishedOnly = false
) {
  let query = supabase.from("employee_schedule_shifts")
    .select(SHIFT_SELECT_BASE, { count: "exact" })
    .eq("tenant_id", tenantId).gte("work_date", startDate).lte("work_date", endDate);
  if (publishedOnly) query = query.eq("is_published", true);
  return query;
}

function employeeName(row: WorkerRow): string {
  const name = `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim();
  return name || "Employee";
}

function toNumber(value: number | string | null): number | null {
  if (value === null || value === undefined || value === "") return null;
  const rate = typeof value === "number" ? value : Number(value);
  return Number.isFinite(rate) ? rate : null;
}

function mapShift(
  row: ShiftRow,
  facilityName: string,
  departmentName: string | null
): EmployeeScheduleShift {
  const status: ShiftStatus =
    row.status ?? (row.worker_id ? "confirmed" : "open");
  return {
    id: row.id,
    workerId: row.worker_id ?? "",
    workDate: row.work_date,
    startTime: row.start_time,
    endTime: row.end_time,
    title: row.title,
    facilityId: row.facility_id,
    facility: facilityName,
    departmentId: row.department_id,
    department: departmentName,
    ratePerHour: toNumber(row.rate_per_hour),
    notes: row.notes,
    status,
    confirmationRequestedAt: row.confirmation_requested_at ?? null,
    confirmedAt: row.confirmed_at ?? null,
    calloutBy: row.callout_by ?? null,
    calloutAt: row.callout_at ?? null,
    calloutReason: row.callout_reason ?? null,
    tags: Array.isArray(row.tags) ? row.tags : [],
    tasks: Array.isArray(row.tasks) ? row.tasks.filter((task) => typeof task === "string" && task.trim()) : [],
    color: typeof row.color === "string" && row.color.trim() ? row.color.trim().toLowerCase() : null,
    unpaidBreakMinutes: typeof row.unpaid_break_minutes === "number" ? row.unpaid_break_minutes : 0,
    repeatRule: row.repeat_rule ?? null,
    repeatDays: Array.isArray(row.repeat_days)
      ? row.repeat_days.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
      : [],
    repeatWeeks: typeof row.repeat_weeks === "number" ? row.repeat_weeks : null,
    billRatePerHour: toNumber(row.bill_rate_per_hour ?? null),
    isPublished: row.is_published !== false,
    isDirty: row.is_dirty === true,
    groupId: row.group_id ?? null,
    seriesId: row.series_id ?? null,
    timezone: row.timezone ?? "America/New_York",
    version: typeof row.version === "number" ? row.version : 1,
    credentialOverride: Boolean(row.credential_override),
    credentialOverrideReason: row.credential_override_reason ?? null,
  };
}

function isMissingRelationError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: string }).code;
  const message = String((error as { message?: string }).message ?? "");
  return code === "42P01" || code === "PGRST205" || code === "42703" || /does not exist|schema cache/i.test(message);
}

function isMissingShiftExtraColumn(error: unknown): boolean {
  if (!isMissingRelationError(error)) return false;
  const message = String((error as { message?: string }).message ?? "");
  return /\btasks\b|\bcolor\b|\bcredential_override/i.test(message);
}

async function withShiftColumns(
  run: (columns: string) => PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null; count?: number | null }>
) {
  const full = await run(SHIFT_SELECT_COLUMNS);
  if (full.error && isMissingShiftExtraColumn(full.error)) {
    const checklist = await run(SHIFT_SELECT_CHECKLIST);
    if (checklist.error && isMissingShiftExtraColumn(checklist.error)) {
      return run(SHIFT_SELECT_BASE);
    }
    return checklist;
  }
  return full;
}

export async function recordScheduleChange(
  supabase: SupabaseClient,
  tenantId: string,
  input: {
    shiftId?: string | null;
    changeType: string;
    summary: string;
    facilityId?: string | null;
    departmentId?: string | null;
    workDate?: string | null;
    workerId?: string | null;
    previousWorkerId?: string | null;
  }
) {
  const payload = {
    tenant_id: tenantId,
    shift_id: input.shiftId ?? null,
    change_type: input.changeType,
    summary: input.summary,
    facility_id: input.facilityId ?? null,
    department_id: input.departmentId ?? null,
    work_date: input.workDate ?? null,
    worker_id: input.workerId ?? null,
    previous_worker_id: input.previousWorkerId ?? null,
  };
  const { error } = await supabase.from("schedule_changes").insert(payload);
  if (!error) return;
  if (isMissingRelationError(error) && /worker_id|previous_worker_id/i.test(String(error.message ?? ""))) {
    const fallback = await supabase.from("schedule_changes").insert({
      tenant_id: payload.tenant_id,
      shift_id: payload.shift_id,
      change_type: payload.change_type,
      summary: payload.summary,
      facility_id: payload.facility_id,
      department_id: payload.department_id,
      work_date: payload.work_date,
    });
    if (fallback.error && !isMissingRelationError(fallback.error)) throw fallback.error;
    return;
  }
  if (!isMissingRelationError(error)) throw error;
}

async function facilityTimezone(supabase: SupabaseClient, tenantId: string, facilityId: string | null): Promise<string> {
  if (!facilityId) return "America/New_York";
  const { data, error } = await supabase
    .from("facility")
    .select("timezone")
    .eq("tenant_id", tenantId)
    .eq("id", facilityId)
    .maybeSingle();
  if (error) {
    if (isMissingRelationError(error)) return "America/New_York";
    throw error;
  }
  const timezone = typeof data?.timezone === "string" ? data.timezone.trim() : "";
  return timezone || "America/New_York";
}

export async function loadWorkerProfileSchedule(supabase: SupabaseClient, tenantId: string, candidateId: string) {
  const { data: workers, error: workerError } = await supabase.from("workers").select("id")
    .eq("tenant_id", tenantId).eq("candidate_id", candidateId);
  if (workerError) throw workerError;
  const ids = (workers ?? []).map((worker) => String(worker.id));
  if (!ids.length) return { total: 0, shifts: [] as Array<{ id: string; title: string; workDate: string; startTime: string; endTime: string }> };
  const { data, error, count } = await supabase.from("employee_schedule_shifts")
    .select("id,title,work_date,start_time,end_time", { count: "exact" })
    .eq("tenant_id", tenantId).eq("is_published", true).in("worker_id", ids).order("work_date", { ascending: false }).limit(100);
  if (error) throw error;
  return { total: count ?? 0, shifts: (data ?? []).map((shift) => ({
    id: String(shift.id), title: String(shift.title ?? "Shift"), workDate: String(shift.work_date),
    startTime: String(shift.start_time), endTime: String(shift.end_time),
  })) };
}

export type ScheduleWeekLoadScope = "full" | "grid" | "workers";

const SHIFT_PAGE_SIZE = 1000;
const WORKER_ID_CHUNK = 200;

export function parseScheduleWeekScope(value: string | null | undefined): ScheduleWeekLoadScope | null {
  const scope = value?.trim() || "full";
  if (scope === "full" || scope === "grid" || scope === "workers") return scope;
  return null;
}

function tenantWorkerDirectoryQuery(supabase: SupabaseClient, tenantId: string) {
  return supabase
    .from("workers")
    .select("id, candidate_id, first_name, last_name, job_role, location, status, source_job_application_id, application_snapshot, max_hours_per_week, reliability_score, attendance_score, primary_position")
    .eq("tenant_id", tenantId)
    .order("first_name", { ascending: true })
    .order("last_name", { ascending: true });
}

async function loadShiftRows(
  supabase: SupabaseClient,
  tenantId: string,
  startDate: string,
  endDate: string,
  facilityId?: string | null,
  allowedFacilityIds?: string[] | null,
): Promise<ShiftRow[]> {
  const scopedFacilityId = facilityId?.trim() || "";
  if (allowedFacilityIds) {
    if (allowedFacilityIds.length === 0) return [];
    if (scopedFacilityId && !allowedFacilityIds.includes(scopedFacilityId)) return [];
  }
  const rows: ShiftRow[] = [];
  for (let from = 0; ; from += SHIFT_PAGE_SIZE) {
    const pageQuery = (columns: string) => {
      let query = supabase
        .from("employee_schedule_shifts")
        .select(columns, { count: "exact" })
        .eq("tenant_id", tenantId)
        .gte("work_date", startDate)
        .lte("work_date", endDate)
        .order("work_date", { ascending: true })
        .order("start_time", { ascending: true })
        .range(from, from + SHIFT_PAGE_SIZE - 1);
      if (scopedFacilityId) query = query.eq("facility_id", scopedFacilityId);
      else if (allowedFacilityIds) query = query.in("facility_id", allowedFacilityIds);
      return query;
    };
    const { data, error } = await withShiftColumns((columns) => pageQuery(columns));
    if (error) throw error;
    const page = (data ?? []) as unknown as ShiftRow[];
    rows.push(...page);
    if (page.length < SHIFT_PAGE_SIZE) break;
  }
  return rows;
}

async function loadShiftFacilityIds(
  supabase: SupabaseClient,
  tenantId: string,
  startDate: string,
  endDate: string,
  facilityId?: string | null,
  allowedFacilityIds?: string[] | null,
): Promise<string[]> {
  const scopedFacilityId = facilityId?.trim() || "";
  if (allowedFacilityIds) {
    if (allowedFacilityIds.length === 0) return [];
    if (scopedFacilityId && !allowedFacilityIds.includes(scopedFacilityId)) return [];
  }
  const ids = new Set<string>();
  for (let from = 0; ; from += SHIFT_PAGE_SIZE) {
    let query = supabase
      .from("employee_schedule_shifts")
      .select("facility_id")
      .eq("tenant_id", tenantId)
      .gte("work_date", startDate)
      .lte("work_date", endDate)
      .range(from, from + SHIFT_PAGE_SIZE - 1);
    if (scopedFacilityId) query = query.eq("facility_id", scopedFacilityId);
    else if (allowedFacilityIds) query = query.in("facility_id", allowedFacilityIds);
    const { data, error } = await query;
    if (error) throw error;
    const page = (data ?? []) as Array<{ facility_id: string | null }>;
    for (const row of page) {
      if (row.facility_id) ids.add(row.facility_id);
    }
    if (page.length < SHIFT_PAGE_SIZE) break;
  }
  return [...ids];
}

async function loadNamedRows(
  supabase: SupabaseClient,
  table: "facility" | "departments",
  tenantId: string,
  ids: string[]
): Promise<NamedRow[]> {
  if (!ids.length) return [];
  const { data, error } = await supabase.from(table).select("id, name").eq("tenant_id", tenantId).in("id", ids);
  if (error) throw error;
  return (data ?? []) as NamedRow[];
}

async function mapWeekShifts(
  supabase: SupabaseClient,
  tenantId: string,
  shifts: ShiftRow[]
): Promise<EmployeeScheduleShift[]> {
  const facilityIds = [...new Set(shifts.map((row) => row.facility_id).filter(Boolean))] as string[];
  const departmentIds = [...new Set(shifts.map((row) => row.department_id).filter(Boolean))] as string[];
  const [facilityData, departmentData] = await Promise.all([
    loadNamedRows(supabase, "facility", tenantId, facilityIds),
    loadNamedRows(supabase, "departments", tenantId, departmentIds),
  ]);
  const facilityById = new Map<string, string>();
  for (const facility of facilityData) {
    facilityById.set(facility.id, facility.name?.trim() || "Facility");
  }
  const departmentById = new Map<string, string>();
  for (const department of departmentData) {
    if (department.name?.trim()) departmentById.set(department.id, department.name.trim());
  }
  return shifts.map((row) =>
    mapShift(
      row,
      row.facility_id ? (facilityById.get(row.facility_id) ?? "Facility") : "No facility",
      row.department_id ? (departmentById.get(row.department_id) ?? null) : null
    )
  );
}

async function loadShiftWorkerLabels(
  supabase: SupabaseClient,
  tenantId: string,
  workerIds: string[]
): Promise<EmployeeScheduleEmployee[]> {
  if (!workerIds.length) return [];
  const rows: WorkerRow[] = [];
  for (let index = 0; index < workerIds.length; index += WORKER_ID_CHUNK) {
    const chunk = workerIds.slice(index, index + WORKER_ID_CHUNK);
    const { data, error } = await supabase
      .from("workers")
      .select("id, candidate_id, first_name, last_name, job_role, primary_position")
      .eq("tenant_id", tenantId)
      .in("id", chunk);
    if (error) throw error;
    rows.push(...((data ?? []) as WorkerRow[]));
  }
  return rows
    .map((row) => {
      const jobRole = row.job_role?.trim() || "Employee";
      return {
        id: row.id,
        profileId: row.candidate_id ?? null,
        name: employeeName(row),
        jobRole: row.primary_position?.trim() || jobRole,
        jobId: null,
        primaryPosition: row.primary_position?.trim() || jobRole,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function loadEnrichedEmployees(
  supabase: SupabaseClient,
  tenantId: string,
  workerRows: WorkerRow[],
  eligibility?: Awaited<ReturnType<typeof loadTenantSchedulingEligibilityData>>
): Promise<EmployeeScheduleEmployee[]> {
  const fallbackWorkerIds = workerRows
    .filter((row) => !jobIdFromSnapshot(row.application_snapshot) && !row.source_job_application_id?.trim())
    .map((row) => row.id)
    .filter(Boolean);
  const sourceApplicationIds = [
    ...new Set(
      workerRows
        .map((row) => row.source_job_application_id?.trim())
        .filter((id): id is string => Boolean(id))
    ),
  ];
  type SourceAppRow = {
    id: string;
    job_requisition_id: string | null;
    job_requisitions?: { msp_client?: string | null } | { msp_client?: string | null }[] | null;
  };
  const [appliedJobsByWorker, sourceAppResult] = await Promise.all([
    fallbackWorkerIds.length
      ? getApplicationAppliedJobsByWorker(supabase, { tenantId, workerIds: fallbackWorkerIds })
      : Promise.resolve(new Map<string, WorkerAppliedJob[]>()),
    sourceApplicationIds.length
      ? queryInChunks<SourceAppRow>(sourceApplicationIds, (chunk) =>
          supabase
            .from("job_applications")
            .select("id, job_requisition_id, job_requisitions(msp_client)")
            .eq("tenant_id", tenantId)
            .eq("job_requisitions.tenant_id", tenantId)
            .in("id", chunk)
        )
      : Promise.resolve({
          data: [] as SourceAppRow[],
          error: null,
        }),
  ]);
  if (sourceAppResult.error) throw sourceAppResult.error;

  const jobIdBySourceApplication = new Map<string, string>();
  const clientBySourceApplication = new Map<string, string>();
  for (const row of sourceAppResult.data ?? []) {
    const jobId = row.job_requisition_id?.trim();
    if (row.id && jobId) jobIdBySourceApplication.set(row.id, jobId);
    const job = Array.isArray(row.job_requisitions) ? row.job_requisitions[0] : row.job_requisitions;
    if (job?.msp_client?.trim()) clientBySourceApplication.set(row.id, job.msp_client.trim());
  }

  return workerRows
    .map((row) => {
      const jobRole = row.job_role?.trim() || "Employee";
      const appliedJobs = appliedJobsByWorker.get(row.id) ?? [];
      const matchedApplied =
        appliedJobs.find(
          (job) => job.title.trim().toLowerCase() === jobRole.toLowerCase()
        ) ?? appliedJobs[0];
      const sourceAppId = row.source_job_application_id?.trim() || "";
      const jobId =
        jobIdFromSnapshot(row.application_snapshot) ||
        (sourceAppId ? jobIdBySourceApplication.get(sourceAppId) ?? null : null) ||
        matchedApplied?.jobId ||
        null;

      return {
        id: row.id,
        profileId: row.candidate_id ?? null,
        client: clientBySourceApplication.get(sourceAppId) || (typeof row.application_snapshot?.client_name === "string" ? row.application_snapshot.client_name.trim() : null),
        location: row.location ?? null,
        status: row.status ?? null,
        name: employeeName(row),
        jobRole: row.primary_position?.trim() || jobRole,
        jobId,
        maxHoursPerWeek: toNumber(row.max_hours_per_week ?? 40) ?? 40,
        reliabilityScore: typeof row.reliability_score === "number" ? row.reliability_score : 80,
        attendanceScore: typeof row.attendance_score === "number" ? row.attendance_score : 80,
        primaryPosition: row.primary_position?.trim() || jobRole,
        qualifications: eligibility?.qualificationsByWorkerId.get(row.id),
        credentials: eligibility?.credentialsByWorkerId.get(row.id),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function weekResponse(input: {
  tenantId: string;
  startDate: string;
  endDate: string;
  scope: ScheduleWeekLoadScope;
  employees: EmployeeScheduleEmployee[];
  shifts: EmployeeScheduleShift[];
  availability?: EmployeeScheduleWeekResponse["availability"];
  budgets?: EmployeeScheduleWeekResponse["budgets"];
  facilityDepartments?: EmployeeScheduleWeekResponse["facilityDepartments"];
  positionRequiredCredentials?: EmployeeScheduleWeekResponse["positionRequiredCredentials"];
  claims?: EmployeeScheduleWeekResponse["claims"];
  offers?: EmployeeScheduleWeekResponse["offers"];
  openShifts?: EmployeeScheduleWeekResponse["openShifts"];
  qualifications?: EmployeeScheduleWeekResponse["qualifications"];
}): EmployeeScheduleWeekResponse {
  return {
    employees: input.employees,
    shifts: input.shifts,
    availability: input.availability ?? [],
    budgets: input.budgets ?? [],
    unpublishedCount: input.shifts.filter((shift) => shift.isDirty || shift.isPublished === false).length,
    facilityDepartments: input.facilityDepartments ?? [],
    positionRequiredCredentials: input.positionRequiredCredentials ?? [],
    claims: input.claims ?? [],
    offers: input.offers ?? [],
    openShifts: input.openShifts ?? [],
    qualifications: input.qualifications ?? [],
    meta: {
      tenantId: input.tenantId,
      start: input.startDate,
      end: input.endDate,
      total: input.shifts.length,
      scope: input.scope,
    },
  };
}

async function loadWeekGrid(
  supabase: SupabaseClient,
  tenantId: string,
  startDate: string,
  endDate: string,
  facilityId?: string | null,
  allowedFacilityIds?: string[] | null,
): Promise<EmployeeScheduleWeekResponse> {
  const [shifts, facilityDepartmentsRaw] = await Promise.all([
    loadShiftRows(supabase, tenantId, startDate, endDate, facilityId, allowedFacilityIds),
    loadTenantFacilityDepartments(supabase, tenantId),
  ]);
  const allowedSet = allowedFacilityIds ? new Set(allowedFacilityIds) : null;
  const facilityDepartments = allowedSet
    ? facilityDepartmentsRaw.filter((dept) => allowedSet.has(dept.facilityId))
    : facilityDepartmentsRaw;
  const workerIds = [...new Set(shifts.map((row) => row.worker_id).filter((id): id is string => Boolean(id)))];
  const shiftIds = shifts.map((row) => row.id);
  const [mappedShifts, employees, openShiftMeta] = await Promise.all([
    mapWeekShifts(supabase, tenantId, shifts),
    loadShiftWorkerLabels(supabase, tenantId, workerIds),
    loadOpenShiftMetadataForShifts(supabase, tenantId, shiftIds, new Map()),
  ]);
  const workerNamesById = new Map(employees.map((e) => [e.id, e.name]));
  const hydrateWorkerName = (workerId: string, fallback: string) =>
    workerNamesById.get(workerId) ?? fallback;
  const enrichedShifts = mappedShifts.map((shift) => ({
    ...shift,
    openShift: openShiftMeta.openShiftByShiftId.get(shift.id) ?? null,
    pendingClaims: (openShiftMeta.claimsByShiftId.get(shift.id) ?? []).map((claim) => ({
      ...claim,
      workerName: hydrateWorkerName(claim.workerId, claim.workerName),
    })),
    activeOffers: (openShiftMeta.offersByShiftId.get(shift.id) ?? []).map((offer) => ({
      ...offer,
      workerName: hydrateWorkerName(offer.workerId, offer.workerName),
    })),
  }));
  return weekResponse({
    tenantId,
    startDate,
    endDate,
    scope: "grid",
    employees,
    shifts: enrichedShifts,
    facilityDepartments,
    claims: enrichedShifts.flatMap((shift) => shift.pendingClaims ?? []),
    offers: enrichedShifts.flatMap((shift) => shift.activeOffers ?? []),
    openShifts: Array.from(openShiftMeta.openShiftByShiftId.values()),
  });
}

async function loadWeekWorkers(
  supabase: SupabaseClient,
  tenantId: string,
  startDate: string,
  endDate: string,
  facilityId?: string | null,
  allowedFacilityIds?: string[] | null,
  locationScope?: ScheduleLocationScope | null,
): Promise<EmployeeScheduleWeekResponse> {
  const [{ data: workerData, error: workerError }, facilityIds] = await Promise.all([
    tenantWorkerDirectoryQuery(supabase, tenantId),
    loadShiftFacilityIds(supabase, tenantId, startDate, endDate, facilityId, allowedFacilityIds),
  ]);
  if (workerError) throw workerError;
  const workerRows = await filterWorkerRowsByScope(
    supabase,
    tenantId,
    (workerData ?? []) as WorkerRow[],
    locationScope,
  );
  const workerIds = workerRows.map((row) => row.id).filter(Boolean);
  const maxHoursByWorkerId = new Map(
    workerRows.map((row) => [row.id, toNumber(row.max_hours_per_week ?? 40) ?? 40])
  );
  const [eligibility, baseEmployees, availability, budgets] = await Promise.all([
    loadTenantSchedulingEligibilityData(supabase, tenantId, workerRows),
    loadEnrichedEmployees(supabase, tenantId, workerRows),
    loadWeekAvailability(supabase, tenantId, workerIds, startDate, endDate, maxHoursByWorkerId),
    loadWeekBudgets(supabase, tenantId, startDate, facilityIds),
  ]);
  const employees = baseEmployees.map((employee) => ({
    ...employee,
    qualifications: eligibility.qualificationsByWorkerId.get(employee.id),
    credentials: eligibility.credentialsByWorkerId.get(employee.id),
  }));
  return weekResponse({
    tenantId,
    startDate,
    endDate,
    scope: "workers",
    employees,
    shifts: [],
    availability,
    budgets,
    positionRequiredCredentials: filterEligibilityByScope(eligibility.requiredCredentials, locationScope),
    qualifications: filterEligibilityByScope(eligibility.qualifications, locationScope),
  });
}

export async function loadEmployeeScheduleWeek(
  supabase: SupabaseClient,
  tenantId: string,
  startDate: string,
  endDate: string,
  facilityId?: string | null,
  scope: ScheduleWeekLoadScope = "full",
  allowedFacilityIds?: string[] | null,
  locationScope?: ScheduleLocationScope | null,
): Promise<EmployeeScheduleWeekResponse> {
  if (scope === "grid") {
    return loadWeekGrid(supabase, tenantId, startDate, endDate, facilityId, allowedFacilityIds);
  }
  if (scope === "workers") {
    return loadWeekWorkers(supabase, tenantId, startDate, endDate, facilityId, allowedFacilityIds, locationScope);
  }

  const workerQuery = tenantWorkerDirectoryQuery(supabase, tenantId);
  const [workerResult, shifts] = await Promise.all([
    workerQuery,
    loadShiftRows(supabase, tenantId, startDate, endDate, facilityId, allowedFacilityIds),
  ]);
  if (workerResult.error) throw workerResult.error;
  const workerRows = await filterWorkerRowsByScope(
    supabase,
    tenantId,
    (workerResult.data ?? []) as WorkerRow[],
    locationScope,
  );
  const workerIds = workerRows.map((row) => row.id).filter(Boolean);
  const facilityIds = [...new Set(shifts.map((row) => row.facility_id).filter(Boolean))] as string[];
  const [eligibility, facilityDepartmentsRaw] = await Promise.all([
    loadTenantSchedulingEligibilityData(supabase, tenantId, workerRows),
    loadTenantFacilityDepartments(supabase, tenantId),
  ]);
  const allowedSet = allowedFacilityIds ? new Set(allowedFacilityIds) : null;
  const facilityDepartments = allowedSet
    ? facilityDepartmentsRaw.filter((dept) => allowedSet.has(dept.facilityId))
    : facilityDepartmentsRaw;
  const [employees, mappedShifts] = await Promise.all([
    loadEnrichedEmployees(supabase, tenantId, workerRows, eligibility),
    mapWeekShifts(supabase, tenantId, shifts),
  ]);
  const workerNamesById = new Map(employees.map((e) => [e.id, e.name]));
  const shiftIds = mappedShifts.map((s) => s.id);
  const maxHoursByWorkerId = new Map(
    workerRows.map((row) => [row.id, toNumber(row.max_hours_per_week ?? 40) ?? 40])
  );
  const [availability, budgets, openShiftMeta] = await Promise.all([
    loadWeekAvailability(supabase, tenantId, workerIds, startDate, endDate, maxHoursByWorkerId),
    loadWeekBudgets(supabase, tenantId, startDate, facilityIds),
    loadOpenShiftMetadataForShifts(supabase, tenantId, shiftIds, workerNamesById),
  ]);

  const enrichedShifts = mappedShifts.map((shift) => ({
    ...shift,
    openShift: openShiftMeta.openShiftByShiftId.get(shift.id) ?? null,
    pendingClaims: openShiftMeta.claimsByShiftId.get(shift.id) ?? [],
    activeOffers: openShiftMeta.offersByShiftId.get(shift.id) ?? [],
  }));
  const allClaims = Array.from(openShiftMeta.claimsByShiftId.values()).flat();
  const allOffers = Array.from(openShiftMeta.offersByShiftId.values()).flat();
  const allOpenShifts = Array.from(openShiftMeta.openShiftByShiftId.values());

  return weekResponse({
    tenantId,
    startDate,
    endDate,
    scope: "full",
    employees,
    shifts: enrichedShifts,
    availability,
    budgets,
    facilityDepartments,
    positionRequiredCredentials: filterEligibilityByScope(eligibility.requiredCredentials, locationScope),
    claims: allClaims,
    offers: allOffers,
    openShifts: allOpenShifts,
    qualifications: filterEligibilityByScope(eligibility.qualifications, locationScope),
  });
}

export async function loadWeekAvailability(
  supabase: SupabaseClient,
  tenantId: string,
  workerIds: string[],
  startDate: string,
  endDate: string,
  knownMaxHoursByWorkerId?: Map<string, number>
): Promise<ScheduleWorkerAvailability[]> {
  if (!workerIds.length) return [];
  type WeeklyRow = {
    worker_id: string;
    weekday: number;
    morning: boolean;
    afternoon: boolean;
    evening: boolean;
    overnight: boolean;
  };
  type UnavailableRow = { worker_id: string; unavailable_date: string; note?: string | null };
  type WorkerHoursRow = { id: string; max_hours_per_week?: number | string | null };

  const [weeklyRes, unavailableRes, workersRes] = await Promise.all([
    queryInChunks<WeeklyRow>(workerIds, (chunk) =>
      supabase
        .from("worker_weekly_availability")
        .select("worker_id, weekday, morning, afternoon, evening, overnight")
        .eq("tenant_id", tenantId)
        .in("worker_id", chunk)
    ),
    queryInChunks<UnavailableRow>(workerIds, (chunk) =>
      supabase
        .from("worker_unavailable_dates")
        .select("worker_id, unavailable_date, note")
        .eq("tenant_id", tenantId)
        .in("worker_id", chunk)
        .gte("unavailable_date", startDate)
        .lte("unavailable_date", endDate)
    ),
    knownMaxHoursByWorkerId
      ? Promise.resolve({ data: [] as WorkerHoursRow[], error: null })
      : queryInChunks<WorkerHoursRow>(workerIds, (chunk) =>
          supabase
            .from("workers")
            .select("id, max_hours_per_week")
            .eq("tenant_id", tenantId)
            .in("id", chunk)
        ),
  ]);

  if (weeklyRes.error && !isMissingRelationError(weeklyRes.error)) throw weeklyRes.error;
  let unavailableRows: UnavailableRow[] = unavailableRes.data ?? [];
  if (unavailableRes.error) {
    if (
      !isMissingRelationError(unavailableRes.error) &&
      !/note/i.test(String((unavailableRes.error as { message?: string }).message ?? ""))
    ) {
      throw unavailableRes.error;
    }
    const retry = await queryInChunks<UnavailableRow>(workerIds, (chunk) =>
      supabase
        .from("worker_unavailable_dates")
        .select("worker_id, unavailable_date")
        .eq("tenant_id", tenantId)
        .in("worker_id", chunk)
        .gte("unavailable_date", startDate)
        .lte("unavailable_date", endDate)
    );
    if (retry.error && !isMissingRelationError(retry.error)) throw retry.error;
    unavailableRows = retry.data ?? [];
  }
  if (workersRes.error && !isMissingRelationError(workersRes.error)) throw workersRes.error;

  const hoursByWorker =
    knownMaxHoursByWorkerId ??
    new Map(
      (workersRes.data ?? []).map((row) => [
        row.id,
        toNumber(row.max_hours_per_week ?? 40) ?? 40,
      ])
    );
  const daysByWorker = new Map<string, ScheduleWorkerAvailability["days"]>();
  for (const row of weeklyRes.data ?? []) {
    const days = daysByWorker.get(row.worker_id) ?? defaultAvailabilityDays();
    days[row.weekday] = {
      weekday: row.weekday,
      morning: row.morning,
      afternoon: row.afternoon,
      evening: row.evening,
      overnight: row.overnight,
    };
    daysByWorker.set(row.worker_id, days);
  }
  const datesByWorker = new Map<string, string[]>();
  const notesByWorker = new Map<string, Array<{ date: string; note: string | null }>>();
  for (const row of unavailableRows) {
    const date = String(row.unavailable_date).slice(0, 10);
    const dates = datesByWorker.get(row.worker_id) ?? [];
    dates.push(date);
    datesByWorker.set(row.worker_id, dates);
    const notes = notesByWorker.get(row.worker_id) ?? [];
    notes.push({ date, note: row.note?.trim() ? row.note.trim() : null });
    notesByWorker.set(row.worker_id, notes);
  }

  return workerIds.map((workerId) => ({
    workerId,
    maxHoursPerWeek: hoursByWorker.get(workerId) ?? 40,
    days: daysByWorker.get(workerId) ?? defaultAvailabilityDays(),
    unavailableDates: datesByWorker.get(workerId) ?? [],
    unavailableDateNotes: notesByWorker.get(workerId) ?? [],
  }));
}

async function loadWeekBudgets(
  supabase: SupabaseClient,
  tenantId: string,
  startDate: string,
  facilityIds: string[]
): Promise<ScheduleWeeklyBudget[]> {
  const facilityQuery = supabase
    .from("facility")
    .select("id, name, timezone, weekly_budget_amount")
    .eq("tenant_id", tenantId)
    .is("archived_at", null);
  const { data: facilities, error: facilityError } = facilityIds.length
    ? await facilityQuery.in("id", facilityIds)
    : await facilityQuery.limit(200);
  if (facilityError) {
    if (isMissingRelationError(facilityError)) return [];
    throw facilityError;
  }

  const ids = ((facilities ?? []) as Array<{ id: string }>).map((row) => row.id);
  const { data: weekly, error: weeklyError } = ids.length
    ? await supabase
        .from("facility_weekly_budgets")
        .select("facility_id, amount")
        .eq("tenant_id", tenantId)
        .eq("week_start", startDate)
        .in("facility_id", ids)
    : { data: [] as Array<{ facility_id: string; amount: number | string }>, error: null };
  if (weeklyError && !isMissingRelationError(weeklyError)) throw weeklyError;
  const weekByFacility = new Map(
    ((weekly ?? []) as Array<{ facility_id: string; amount: number | string }>).map((row) => [
      row.facility_id,
      toNumber(row.amount),
    ])
  );

  return ((facilities ?? []) as Array<{
    id: string;
    name: string | null;
    timezone?: string | null;
    weekly_budget_amount?: number | string | null;
  }>).map((row) => ({
    facilityId: row.id,
    facilityName: row.name?.trim() || "Location",
    timezone: row.timezone?.trim() || "America/New_York",
    weeklyBudgetAmount: toNumber(row.weekly_budget_amount ?? null),
    weekAmount: weekByFacility.get(row.id) ?? toNumber(row.weekly_budget_amount ?? null),
  }));
}

export async function assertNoWorkerShiftOverlap(
  supabase: SupabaseClient,
  tenantId: string,
  value: ParsedEmployeeScheduleShift,
  excludeShiftId?: string | null
) {
  if (!value.workerId) return;
  const fromDate = addDaysToIsoDate(value.workDate, -1);
  const toDate = addDaysToIsoDate(value.workDate, 1);
  const { data, error } = await supabase
    .from("employee_schedule_shifts")
    .select("id, title, work_date, start_time, end_time")
    .eq("tenant_id", tenantId)
    .eq("worker_id", value.workerId)
    .gte("work_date", fromDate)
    .lte("work_date", toDate);

  if (error) throw error;

  const excludeId = excludeShiftId?.trim() || "";
  const conflict = ((data ?? []) as Array<{
    id: string;
    title: string;
    work_date: string;
    start_time: string;
    end_time: string;
  }>).find((row) => {
    if (excludeId && row.id === excludeId) return false;
    return shiftsOverlap(
      {
        workDate: value.workDate,
        startTime: value.startTime,
        endTime: value.endTime,
      },
      {
        workDate: row.work_date,
        startTime: row.start_time,
        endTime: row.end_time,
      }
    );
  });

  if (conflict) {
    throw new EmployeeScheduleConflictError(
      formatEmployeeShiftOverlapMessage({
        title: conflict.title,
        workDate: conflict.work_date,
        startTime: conflict.start_time,
        endTime: conflict.end_time,
      })
    );
  }
}

function shiftPaidMinutesRaw(input: {
  workDate: string;
  startTime: string;
  endTime: string;
  unpaidBreakMinutes?: number | null;
}): number {
  const interval = shiftIntervalMinutes({
    workDate: input.workDate.slice(0, 10),
    startTime: input.startTime,
    endTime: input.endTime,
  });
  if (!interval) return 0;
  const breakMins =
    typeof input.unpaidBreakMinutes === "number" && Number.isFinite(input.unpaidBreakMinutes)
      ? Math.max(0, input.unpaidBreakMinutes)
      : 0;
  return Math.max(0, interval.end - interval.start - breakMins);
}

export async function assertWorkerWeeklyHoursLimit(
  supabase: SupabaseClient,
  tenantId: string,
  input: {
    workerId: string | null | undefined;
    workDate: string;
    startTime: string;
    endTime: string;
    unpaidBreakMinutes?: number | null;
    excludeShiftId?: string | null;
    hoursOverride?: boolean;
    actorUserId?: string | null;
  },
) {
  const workerId = input.workerId?.trim();
  if (!workerId) return;

  const dateStr = input.workDate.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return;

  const { data: worker, error: workerError } = await supabase
    .from("workers")
    .select("first_name, max_hours_per_week")
    .eq("tenant_id", tenantId)
    .eq("id", workerId)
    .maybeSingle();
  if (workerError || !worker) return;

  const rawMax = Number((worker as { max_hours_per_week?: number | string | null }).max_hours_per_week);
  const tenantRules = await loadTenantSchedulingRules(supabase, tenantId).catch(() => null);
  const tenantDefault = tenantRules?.maxHoursPerWeekDefault ?? 40;
  const maxHours = Number.isFinite(rawMax) && rawMax > 0 ? Math.min(80, Math.max(8, rawMax)) : tenantDefault;
  const firstName =
    String((worker as { first_name?: string | null }).first_name ?? "").trim() || "This worker";

  const anchor = easternWallClockToDate(Number(match[1]), Number(match[2]), Number(match[3]));
  const weekStart = easternDateString(startOfEasternWeek(anchor));
  const weekEnd = easternDateString(addEasternDays(startOfEasternWeek(anchor), 6));

  let weekRes = await supabase
    .from("employee_schedule_shifts")
    .select("id, work_date, start_time, end_time, unpaid_break_minutes")
    .eq("tenant_id", tenantId)
    .eq("worker_id", workerId)
    .gte("work_date", weekStart)
    .lte("work_date", weekEnd)
    .is("cancelled_at", null);

  if (weekRes.error && /cancelled_at|does not exist|schema cache/i.test(String(weekRes.error.message ?? ""))) {
    weekRes = await supabase
      .from("employee_schedule_shifts")
      .select("id, work_date, start_time, end_time, unpaid_break_minutes")
      .eq("tenant_id", tenantId)
      .eq("worker_id", workerId)
      .gte("work_date", weekStart)
      .lte("work_date", weekEnd);
  }
  if (weekRes.error) throw weekRes.error;

  const excludeId = input.excludeShiftId?.trim() || "";
  let existingMinutes = 0;
  for (const row of (weekRes.data ?? []) as Array<{
    id: string;
    work_date: string;
    start_time: string;
    end_time: string;
    unpaid_break_minutes?: number | null;
  }>) {
    if (excludeId && row.id === excludeId) continue;
    existingMinutes += shiftPaidMinutesRaw({
      workDate: String(row.work_date),
      startTime: String(row.start_time),
      endTime: String(row.end_time),
      unpaidBreakMinutes: row.unpaid_break_minutes,
    });
  }

  const candidateMinutes = shiftPaidMinutesRaw({
    workDate: dateStr,
    startTime: input.startTime,
    endTime: input.endTime,
    unpaidBreakMinutes: input.unpaidBreakMinutes,
  });
  const projectedHours = Math.round(((existingMinutes + candidateMinutes) / 60) * 100) / 100;
  if (projectedHours <= maxHours) return;

  if (!input.hoursOverride) {
    throw new EmployeeScheduleConflictError(
      `${firstName} would reach ${projectedHours}h this week (limit ${maxHours}h/wk).`,
      "HOURS_LIMIT_WARNING",
    );
  }

  try {
    await supabase.from("analytics_audit_logs").insert({
      tenant_id: tenantId,
      actor_user_id: input.actorUserId ?? null,
      action: "hours_limit.override",
      resource_type: "employee_schedule_shift",
      resource_id: excludeId || workerId,
      metadata: {
        workerId,
        workDate: dateStr,
        projectedHours,
        maxHoursPerWeek: maxHours,
      },
    });
  } catch {
    // Audit logging must not block an explicitly confirmed override.
  }
}

/**
 * SMB Edition FSD P10: the facility-assignment gate becomes a scheduling gate. Someone who
 * has not been approved as a worker (converted, not archived) cannot be scheduled at a
 * location. Staffing tenants (or an edition lookup error) keep today's behaviour.
 */
async function assertSmbScheduleWorkerApproved(
  supabase: SupabaseClient,
  tenantId: string,
  workerId: string | null | undefined
) {
  if (!workerId) return;
  const smb = await isSmbTenant(supabase, tenantId).catch((editionError: unknown) => {
    console.error("[employee-schedule] edition lookup failed; skipping SMB approval gate", editionError);
    return false;
  });
  if (!smb) return;
  const { data, error } = await supabase
    .from("workers")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("id", workerId)
    .eq("conversion_status", "converted")
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw error;
  if (!data?.id) {
    // Matches the route's 400 pattern ("must be").
    throw new Error("This person must be approved as a worker before they can be scheduled at a location.");
  }
}

async function filterWorkerRowsByScope(
  supabase: SupabaseClient,
  tenantId: string,
  workerRows: WorkerRow[],
  locationScope?: ScheduleLocationScope | null,
): Promise<WorkerRow[]> {
  if (!locationScope?.isScoped) return workerRows;
  const scoped = await resolveScopedWorkerIds(supabase, tenantId, locationScope);
  if (!scoped) return workerRows;
  return workerRows.filter(
    (row) =>
      scoped.employmentWorkerIds.has(row.id) ||
      (row.candidate_id ? scoped.candidateWorkerIds.has(row.candidate_id) : false),
  );
}

function filterEligibilityByScope<T extends { facilityId?: string | null; clientId?: string | null }>(
  rows: T[],
  locationScope?: ScheduleLocationScope | null,
): T[] {
  if (!locationScope?.isScoped) return rows;
  const facilities = new Set(locationScope.facilityIds);
  const clients = new Set(locationScope.clientIds);
  return rows.filter((row) => {
    if (row.facilityId) return facilities.has(row.facilityId);
    if (row.clientId) return clients.has(row.clientId);
    return true;
  });
}

async function evaluateAssignmentEligibility(
  supabase: SupabaseClient,
  tenantId: string,
  input: {
    workerId: string;
    title: string;
    facilityId: string | null;
  },
) {
  const [eligibility, rules, smb, facilityRes] = await Promise.all([
    loadTenantSchedulingEligibilityData(supabase, tenantId),
    loadTenantSchedulingRules(supabase, tenantId).catch(() => null),
    isSmbTenant(supabase, tenantId).catch(() => false),
    input.facilityId
      ? supabase.from("facility").select("id, client_id").eq("tenant_id", tenantId).eq("id", input.facilityId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  const facilityClientId = (facilityRes.data as { client_id?: string | null } | null)?.client_id ?? null;
  const targetId = smb ? input.facilityId : (facilityClientId || input.facilityId);
  const usingFacility = Boolean(smb || (!facilityClientId && input.facilityId));
  const configuredTargetHasClearances = Boolean(
    targetId &&
      eligibility.qualifications.some((row) => {
        if (row.status !== "cleared") return false;
        return usingFacility ? row.facilityId === targetId : row.clientId === targetId;
      }),
  );
  return evaluateWorkerEligibilityForShift({
    employee: {
      id: input.workerId,
      qualifications: eligibility.qualificationsByWorkerId.get(input.workerId),
      credentials: eligibility.credentialsByWorkerId.get(input.workerId),
    },
    shift: { title: input.title, facilityId: input.facilityId },
    isSmb: smb,
    facilityClientId,
    requiredCredentials: eligibility.requiredCredentials,
    configuredTargetHasClearances,
    requireApprovedCredentials: rules?.requireApprovedCredentials !== false,
  });
}

async function assertAssignmentEligibility(
  supabase: SupabaseClient,
  tenantId: string,
  input: {
    workerId: string;
    title: string;
    facilityId: string | null;
    credentialOverride?: boolean;
  },
  options?: { canOverrideCredentials?: boolean },
) {
  const evalResult = await evaluateAssignmentEligibility(supabase, tenantId, input);
  const blocked = !evalResult.credentialOk || !evalResult.qualificationOk;
  if (!blocked) return { evalResult, overrideApplied: false };
  if (!input.credentialOverride) {
    if (!evalResult.credentialOk) {
      const missingList = [...evalResult.missingCredentials, ...evalResult.expiredCredentials].join(", ");
      throw new EmployeeScheduleConflictError(
        options?.canOverrideCredentials === false
          ? `Missing required credential(s) for ${input.title}: ${missingList}. Only an Admin can override credential blocks.`
          : `Missing required credential(s) for ${input.title}: ${missingList}. Use Credential Override to proceed.`,
        "MISSING_CREDENTIALS",
      );
    }
    throw new EmployeeScheduleConflictError(
      options?.canOverrideCredentials === false
        ? `Missing client or location clearance for ${input.title}. Only an Admin can override clearance blocks.`
        : `Missing client or location clearance for ${input.title}. Use Credential Override to proceed.`,
      "MISSING_CREDENTIALS",
    );
  }
  if (options?.canOverrideCredentials === false) {
    throw new SchedulingError(
      "Only an Admin can override credential or clearance blocks.",
      "FORBIDDEN",
      403,
    );
  }
  return { evalResult, overrideApplied: true };
}

export async function createEmployeeScheduleShift(
  supabase: SupabaseClient,
  tenantId: string,
  input: CreateEmployeeScheduleShiftInput,
  options?: { canOverrideCredentials?: boolean },
) {
  if (input.credentialOverride && options?.canOverrideCredentials === false) {
    throw new SchedulingError(
      "Only an Admin can override credential or clearance blocks.",
      "FORBIDDEN",
      403,
    );
  }
  const parsed = parseEmployeeScheduleShiftInput(input);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  const parsedExtras = parseEmployeeScheduleShiftExtras(input);
  if (!parsedExtras.ok) {
    throw new Error(parsedExtras.error);
  }

  const value = parsed.value;
  const extras = parsedExtras.value;
  await assertSmbScheduleWorkerApproved(supabase, tenantId, value.workerId);
  await assertNoWorkerShiftOverlap(supabase, tenantId, value);
  if (value.workerId) {
    const { workerTimeOffReason } = await import("./schedule-ranking-service");
    const offReason = await workerTimeOffReason(supabase, tenantId, value.workerId, value.workDate, value.startTime, value.endTime);
    if (offReason) {
      throw new EmployeeScheduleConflictError(
        `This worker is on approved time off (${offReason}) that day.`,
        "TIME_OFF",
      );
    }
    const { assertAvailabilityAssignment } = await import("./schedule-admin-service");
    await assertAvailabilityAssignment(supabase, tenantId, {
      workerId: value.workerId,
      workDate: value.workDate,
      startTime: value.startTime,
      endTime: value.endTime,
      availabilityOverride: Boolean(input.availabilityOverride),
    });
    await assertWorkerWeeklyHoursLimit(supabase, tenantId, {
      workerId: value.workerId,
      workDate: value.workDate,
      startTime: value.startTime,
      endTime: value.endTime,
      unpaidBreakMinutes: extras.unpaidBreakMinutes,
      hoursOverride: Boolean(input.hoursOverride),
    });
    await assertAssignmentEligibility(
      supabase,
      tenantId,
      {
        workerId: value.workerId,
        title: value.title,
        facilityId: value.facilityId,
        credentialOverride: Boolean(input.credentialOverride),
      },
      options,
    );
  }

  const initialStatus: ShiftStatus = value.workerId
    ? extras.status === "confirmed"
      ? "confirmed"
      : "unconfirmed"
    : "open";

  const timezone = await facilityTimezone(supabase, tenantId, value.facilityId);
  const insertRow = {
    tenant_id: tenantId,
    worker_id: value.workerId,
    facility_id: value.facilityId,
    department_id: value.departmentId,
    work_date: value.workDate,
    start_time: value.startTime,
    end_time: value.endTime,
    title: value.title,
    rate_per_hour: value.ratePerHour,
    notes: value.notes,
    status: initialStatus,
    confirmed_at: initialStatus === "confirmed" ? new Date().toISOString() : null,
    tags: extras.tags,
    tasks: extras.tasks,
    color: extras.color,
    unpaid_break_minutes: extras.unpaidBreakMinutes,
    repeat_rule: extras.repeatRule,
    repeat_days: extras.repeatDays,
    repeat_weeks: extras.repeatWeeks,
    bill_rate_per_hour: extras.billRatePerHour,
    series_id: extras.seriesId,
    group_id: extras.groupId,
    is_published: false,
    is_dirty: true,
    timezone,
  };
  let inserted = await withShiftColumns((columns) =>
    supabase.from("employee_schedule_shifts").insert(insertRow).select(columns).single()
  );
  if (inserted.error && isMissingShiftExtraColumn(inserted.error)) {
    if (extras.tasks.length > 0 || extras.color) {
      throw new Error("Shift checklist columns are not available yet. Apply the shift tasks and color migration.");
    }
    const { tasks: _tasks, color: _color, ...baseRow } = insertRow;
    void _tasks;
    void _color;
    inserted = await supabase.from("employee_schedule_shifts").insert(baseRow).select(SHIFT_SELECT_BASE).single();
  }
  const data = inserted.data as ShiftRow | null;
  const error = inserted.error;

  if (error) throw error;
  if (!data) throw new Error("Failed to create shift.");

  let facilityName = "No facility";
  if (data.facility_id) {
    const { data: facility } = await supabase
      .from("facility")
      .select("name")
      .eq("tenant_id", tenantId)
      .eq("id", data.facility_id)
      .maybeSingle();
    facilityName = facility?.name?.trim() || "Facility";
  }

  await recordScheduleChange(supabase, tenantId, {
    shiftId: data.id,
    changeType: value.workerId ? "assigned" : "added",
    summary: value.workerId ? `Added ${value.title} and assigned a worker` : `Added open ${value.title} shift`,
    facilityId: data.facility_id,
    departmentId: data.department_id,
    workDate: data.work_date,
    workerId: value.workerId,
  });

  return mapShift(data as ShiftRow, facilityName, null);
}

/**
 * Quick add posts several unassigned shifts in one insert. Pickup settings
 * (first to claim, no deadline, no incentive) are not stored yet; each row is
 * an unpublished open shift with a shared group id when a day has more than one slot.
 */
export async function createEmployeeScheduleQuickAdd(
  supabase: SupabaseClient,
  tenantId: string,
  input: QuickAddBatchInput
) {
  const parsed = parseQuickAddBatchInput(input);
  if (!parsed.ok) {
    throw new QuickAddValidationError(parsed.error, parsed.status, parsed.code);
  }
  const value = parsed.value;
  const timezone = await facilityTimezone(supabase, tenantId, value.facilityId);
  const rows = value.workDates.flatMap((workDate) => {
    const groupId = value.slots > 1 ? crypto.randomUUID() : null;
    return Array.from({ length: value.slots }, () => ({
      tenant_id: tenantId,
      worker_id: null,
      facility_id: value.facilityId,
      department_id: value.departmentId,
      work_date: workDate,
      start_time: value.startTime,
      end_time: value.endTime,
      title: value.title,
      rate_per_hour: null,
      notes: null,
      status: "open" as const,
      confirmed_at: null,
      tags: [],
      unpaid_break_minutes: 0,
      repeat_rule: null,
      repeat_days: [],
      repeat_weeks: null,
      bill_rate_per_hour: null,
      series_id: null,
      group_id: groupId,
      is_published: false,
      is_dirty: true,
      timezone,
    }));
  });

  const { data, error } = await withShiftColumns((columns) =>
    supabase.from("employee_schedule_shifts").insert(rows).select(columns)
  );
  if (error) throw error;

  const inserted = (data ?? []) as unknown as ShiftRow[];
  if (inserted.length !== rows.length) {
    throw new Error("Failed to create shift.");
  }

  const names = await resolveFacilityAndDepartmentNames(
    supabase,
    tenantId,
    value.facilityId,
    value.departmentId
  );

  for (const row of inserted) {
    await recordScheduleChange(supabase, tenantId, {
      shiftId: row.id,
      changeType: "added",
      summary: `Added open ${value.title} shift`,
      facilityId: row.facility_id,
      departmentId: row.department_id,
      workDate: row.work_date,
      workerId: null,
    });
  }

  return inserted
    .slice()
    .sort((a, b) => a.work_date.localeCompare(b.work_date) || a.start_time.localeCompare(b.start_time))
    .map((row) => mapShift(row, names.facilityName, names.departmentName));
}

async function resolveFacilityAndDepartmentNames(
  supabase: SupabaseClient,
  tenantId: string,
  facilityId: string | null,
  departmentId: string | null
) {
  let facilityName = "No facility";
  if (facilityId) {
    const { data: facility } = await supabase
      .from("facility")
      .select("name")
      .eq("tenant_id", tenantId)
      .eq("id", facilityId)
      .maybeSingle();
    facilityName = facility?.name?.trim() || "Facility";
  }

  let departmentName: string | null = null;
  if (departmentId) {
    const { data: department } = await supabase
      .from("departments")
      .select("name")
      .eq("tenant_id", tenantId)
      .eq("id", departmentId)
      .maybeSingle();
    departmentName = department?.name?.trim() || null;
  }

  return { facilityName, departmentName };
}

export async function updateEmployeeScheduleShift(
  supabase: SupabaseClient,
  tenantId: string,
  shiftId: string,
  input: CreateEmployeeScheduleShiftInput,
  actorUserId?: string | null,
  options?: { canOverrideCredentials?: boolean },
) {
  if (input.credentialOverride && options?.canOverrideCredentials === false) {
    throw new SchedulingError(
      "Only an Admin can override credential or clearance blocks.",
      "FORBIDDEN",
      403,
    );
  }
  const id = shiftId.trim();
  if (!id) {
    throw new Error("Shift id is required.");
  }

  const parsed = parseEmployeeScheduleShiftInput(input);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  const parsedExtras = parseEmployeeScheduleShiftExtras(input);
  if (!parsedExtras.ok) {
    throw new Error(parsedExtras.error);
  }

  const { data: existing, error: existingError } = await withShiftColumns((columns) =>
    supabase
      .from("employee_schedule_shifts")
      .select(columns)
      .eq("tenant_id", tenantId)
      .eq("id", id)
      .maybeSingle()
  );
  if (existingError) throw existingError;
  if (!existing) {
    throw new Error("Shift not found.");
  }

  const value = parsed.value;
  const extras = parsedExtras.value;
  await assertSmbScheduleWorkerApproved(supabase, tenantId, value.workerId);
  await assertNoWorkerShiftOverlap(supabase, tenantId, value, id);
  if (value.workerId) {
    const { workerTimeOffReason } = await import("./schedule-ranking-service");
    const offReason = await workerTimeOffReason(supabase, tenantId, value.workerId, value.workDate, value.startTime, value.endTime);
    if (offReason) {
      throw new EmployeeScheduleConflictError(
        `This worker is on approved time off (${offReason}) that day.`,
        "TIME_OFF",
      );
    }
    const scheduleChanged =
      ((existing as ShiftRow).worker_id ?? null) !== value.workerId ||
      String((existing as ShiftRow).work_date).slice(0, 10) !== value.workDate ||
      String((existing as ShiftRow).start_time).slice(0, 5) !== value.startTime ||
      String((existing as ShiftRow).end_time).slice(0, 5) !== value.endTime;
    if (scheduleChanged || input.availabilityOverride) {
      const { assertAvailabilityAssignment } = await import("./schedule-admin-service");
      await assertAvailabilityAssignment(supabase, tenantId, {
        workerId: value.workerId,
        workDate: value.workDate,
        startTime: value.startTime,
        endTime: value.endTime,
        availabilityOverride: Boolean(input.availabilityOverride),
        actorUserId,
        shiftId: id,
      });
    }
    if (scheduleChanged || input.hoursOverride) {
      await assertWorkerWeeklyHoursLimit(supabase, tenantId, {
        workerId: value.workerId,
        workDate: value.workDate,
        startTime: value.startTime,
        endTime: value.endTime,
        unpaidBreakMinutes: extras.unpaidBreakMinutes,
        excludeShiftId: id,
        hoursOverride: Boolean(input.hoursOverride),
        actorUserId,
      });
    }
  }

  const prevWorkerId = (existing as ShiftRow).worker_id ?? null;
  const workerChanged = prevWorkerId !== value.workerId;
  let overrideApplied = Boolean(input.credentialOverride);
  let overrideAuditPayload: {
    missingCredentials: string[];
    expiredCredentials: string[];
    qualificationStatus: string;
  } | null = null;

  const titleChanged = String((existing as ShiftRow).title ?? "") !== value.title;
  const facilityChanged = ((existing as ShiftRow).facility_id ?? null) !== value.facilityId;
  if (value.workerId && (workerChanged || titleChanged || facilityChanged || input.credentialOverride)) {
    const assignment = await assertAssignmentEligibility(
      supabase,
      tenantId,
      {
        workerId: value.workerId,
        title: value.title,
        facilityId: value.facilityId,
        credentialOverride: Boolean(input.credentialOverride),
      },
      options,
    );
    if (assignment.overrideApplied) {
      overrideApplied = true;
      overrideAuditPayload = {
        missingCredentials: assignment.evalResult.missingCredentials,
        expiredCredentials: assignment.evalResult.expiredCredentials,
        qualificationStatus: assignment.evalResult.qualificationStatus,
      };
    }
  }
  let nextStatus: ShiftStatus = ((existing as ShiftRow).status ?? (prevWorkerId ? "confirmed" : "open")) as ShiftStatus;
  let nextConfirmedAt = (existing as ShiftRow).confirmed_at ?? null;
  let nextConfirmReqAt = (existing as ShiftRow).confirmation_requested_at ?? null;
  let nextCalloutBy = (existing as ShiftRow).callout_by ?? null;
  let nextCalloutAt = (existing as ShiftRow).callout_at ?? null;
  let nextCalloutReason = (existing as ShiftRow).callout_reason ?? null;

  if (workerChanged) {
    if (value.workerId) {
      nextStatus = extras.status === "confirmed" ? "confirmed" : "unconfirmed";
      nextConfirmedAt = nextStatus === "confirmed" ? new Date().toISOString() : null;
      nextConfirmReqAt = null;
      nextCalloutBy = null;
      nextCalloutAt = null;
      nextCalloutReason = null;
    } else {
      nextStatus = "open";
      nextConfirmedAt = null;
      nextConfirmReqAt = null;
    }
  } else if (extras.status) {
    nextStatus = extras.status;
  }

  const updatePayload: Record<string, unknown> = {
    worker_id: value.workerId,
    facility_id: value.facilityId,
    department_id: value.departmentId,
    work_date: value.workDate,
    start_time: value.startTime,
    end_time: value.endTime,
    title: value.title,
    rate_per_hour: value.ratePerHour,
    notes: value.notes,
    status: nextStatus,
    confirmed_at: nextConfirmedAt,
    confirmation_requested_at: nextConfirmReqAt,
    callout_by: nextCalloutBy,
    callout_at: nextCalloutAt,
    callout_reason: nextCalloutReason,
  };
  if (input.tags !== undefined) updatePayload.tags = extras.tags;
  if (input.tasks !== undefined) updatePayload.tasks = extras.tasks;
  if (input.color !== undefined) updatePayload.color = extras.color;
  if (input.unpaidBreakMinutes !== undefined) updatePayload.unpaid_break_minutes = extras.unpaidBreakMinutes;
  if (input.repeatRule !== undefined) updatePayload.repeat_rule = extras.repeatRule;
  if (input.repeatDays !== undefined) updatePayload.repeat_days = extras.repeatDays;
  if (input.repeatWeeks !== undefined) updatePayload.repeat_weeks = extras.repeatWeeks;
  if (input.billRatePerHour !== undefined) updatePayload.bill_rate_per_hour = extras.billRatePerHour;
  if (input.seriesId !== undefined) updatePayload.series_id = extras.seriesId;
  if (input.groupId !== undefined) updatePayload.group_id = extras.groupId;
  updatePayload.is_dirty = true;
  updatePayload.is_published = false;
  updatePayload.timezone = await facilityTimezone(supabase, tenantId, value.facilityId);
  if (overrideApplied && value.workerId) {
    updatePayload.credential_override = true;
    updatePayload.credential_override_by = actorUserId ?? null;
    updatePayload.credential_override_at = new Date().toISOString();
    updatePayload.credential_override_reason =
      input.credentialOverrideReason?.trim() || "Admin credential override";
  } else if (workerChanged) {
    updatePayload.credential_override = false;
    updatePayload.credential_override_by = null;
    updatePayload.credential_override_at = null;
    updatePayload.credential_override_reason = null;
  }

  let updated: { data: unknown; error: { message?: string; code?: string } | null } = await withShiftColumns((columns) =>
    supabase
      .from("employee_schedule_shifts")
      .update(updatePayload)
      .eq("tenant_id", tenantId)
      .eq("id", id)
      .select(columns)
      .maybeSingle()
  );
  if (updated.error && isMissingShiftExtraColumn(updated.error)) {
    if ((extras.tasks.length > 0 && input.tasks !== undefined) || (extras.color && input.color !== undefined)) {
      throw new Error("Shift checklist columns are not available yet. Apply the shift tasks and color migration.");
    }
    delete updatePayload.tasks;
    delete updatePayload.color;
    delete updatePayload.credential_override;
    delete updatePayload.credential_override_by;
    delete updatePayload.credential_override_at;
    delete updatePayload.credential_override_reason;
    updated = await supabase
      .from("employee_schedule_shifts")
      .update(updatePayload)
      .eq("tenant_id", tenantId)
      .eq("id", id)
      .select(SHIFT_SELECT_BASE)
      .maybeSingle();
  }
  const data = updated.data as ShiftRow | null;
  const error = updated.error;

  if (error) throw error;
  if (!data) {
    throw new Error("Shift not found.");
  }

  if (overrideAuditPayload && value.workerId) {
    await recordCredentialOverrideAudit(supabase, tenantId, actorUserId, {
      shiftId: id,
      workerId: value.workerId,
      positionTitle: value.title,
      missingCredentials: overrideAuditPayload.missingCredentials,
      expiredCredentials: overrideAuditPayload.expiredCredentials,
      qualificationStatus: overrideAuditPayload.qualificationStatus,
      reason: input.credentialOverrideReason?.trim() || null,
    });
  }

  const { facilityName, departmentName } = await resolveFacilityAndDepartmentNames(
    supabase,
    tenantId,
    data.facility_id,
    data.department_id
  );
  await recordScheduleChange(supabase, tenantId, {
    shiftId: data.id,
    changeType: workerChanged ? (value.workerId ? "assigned" : "unassigned") : "edited",
    summary: workerChanged
      ? value.workerId
        ? `Assigned a worker to ${value.title}`
        : `Unassigned ${value.title}`
      : `Edited ${value.title}`,
    facilityId: data.facility_id,
    departmentId: data.department_id,
    workDate: data.work_date,
    workerId: value.workerId,
    previousWorkerId: workerChanged ? prevWorkerId : null,
  });
  return mapShift(data as ShiftRow, facilityName, departmentName);
}

export type ShiftStatusAction = "confirm" | "request_confirmation" | "callout" | "clear_callout";

export async function transitionEmployeeScheduleShiftStatus(
  supabase: SupabaseClient,
  tenantId: string,
  shiftId: string,
  action: ShiftStatusAction,
  reason?: string | null
): Promise<EmployeeScheduleShift> {
  const id = shiftId.trim();
  if (!id) throw new Error("Shift id is required.");

  const { data: existing, error: fetchError } = await withShiftColumns((columns) =>
    supabase
      .from("employee_schedule_shifts")
      .select(columns)
      .eq("tenant_id", tenantId)
      .eq("id", id)
      .maybeSingle()
  );
  if (fetchError) throw fetchError;
  if (!existing) throw new Error("Shift not found.");

  const row = existing as ShiftRow;
  const nowIso = new Date().toISOString();
  const cleanReason = reason?.trim() ? reason.trim().slice(0, 400) : null;
  if (cleanReason && /<\/?[a-z][^>]*>/i.test(cleanReason)) {
    throw new Error("Reason must be plain text without HTML tags.");
  }

  let updatePayload: Record<string, unknown>;
  if (action === "confirm") {
    if (!row.worker_id) throw new Error("Assign an employee before confirming this shift.");
    updatePayload = { status: "confirmed", confirmed_at: nowIso };
  } else if (action === "request_confirmation") {
    if (!row.worker_id) throw new Error("Assign an employee before requesting confirmation.");
    if ((row.status ?? "unconfirmed") !== "unconfirmed") {
      throw new Error("Request confirmation is only available on unconfirmed shifts.");
    }
    if (row.confirmation_requested_at) {
      const { facilityName, departmentName } = await resolveFacilityAndDepartmentNames(
        supabase,
        tenantId,
        row.facility_id,
        row.department_id,
      );
      return mapShift(row, facilityName, departmentName);
    }
    updatePayload = { confirmation_requested_at: nowIso };
  } else if (action === "callout") {
    if (!row.worker_id) throw new Error("Only an assigned shift can be marked as a call-out.");
    updatePayload = {
      status: "callout",
      callout_by: row.worker_id,
      callout_at: nowIso,
      callout_reason: cleanReason,
      worker_id: null,
      confirmed_at: null,
      confirmation_requested_at: null,
    };
  } else if (action === "clear_callout") {
    updatePayload = {
      status: row.worker_id ? "unconfirmed" : "open",
      callout_by: null,
      callout_at: null,
      callout_reason: null,
    };
  } else {
    throw new Error("Invalid shift action.");
  }
  const liveConfirmation = action === "confirm" || action === "request_confirmation";
  if (!liveConfirmation || row.is_published === false || row.is_dirty === true) {
    updatePayload.is_dirty = true;
    updatePayload.is_published = false;
  }

  const updatedStatus = await withShiftColumns((columns) =>
    supabase
      .from("employee_schedule_shifts")
      .update(updatePayload)
      .eq("tenant_id", tenantId)
      .eq("id", id)
      .select(columns)
      .single()
  );
  const data = updatedStatus.data as ShiftRow | null;
  const error = updatedStatus.error;
  if (error) throw error;
  if (!data) throw new Error("Shift not found.");

  const { facilityName, departmentName } = await resolveFacilityAndDepartmentNames(
    supabase,
    tenantId,
    data.facility_id,
    data.department_id
  );
  if (!liveConfirmation || row.is_published === false || row.is_dirty === true) {
    await recordScheduleChange(supabase, tenantId, {
      shiftId: data.id,
      changeType: action === "callout" ? "call_out" : "edited",
      summary:
        action === "callout"
          ? `Call-out recorded for ${row.title}`
          : action === "request_confirmation"
            ? `Confirmation requested for ${row.title}`
            : `Updated ${row.title} status`,
      facilityId: data.facility_id,
      departmentId: data.department_id,
      workDate: data.work_date,
      workerId: action === "callout" ? null : row.worker_id,
      previousWorkerId: action === "callout" ? row.worker_id : null,
    });
  }
  if (action === "request_confirmation" && row.worker_id) {
    await notifyWorkerConfirmationRequest(supabase, tenantId, row.worker_id, data as ShiftRow, facilityName);
  }
  return mapShift(data as ShiftRow, facilityName, departmentName);
}

async function notifyWorkerConfirmationRequest(
  supabase: SupabaseClient,
  tenantId: string,
  workerId: string,
  shift: ShiftRow,
  facilityName: string,
) {
  const { notifyWorkersMultiChannel, WORKER_SCHEDULE_PORTAL_LINK } = await import("./schedule-notifications");
  const when = `${String(shift.work_date).slice(0, 10)} ${String(shift.start_time).slice(0, 5)}–${String(shift.end_time).slice(0, 5)}`;
  await notifyWorkersMultiChannel(supabase, {
    tenantId,
    employmentWorkerIds: [workerId],
    type: "schedule_confirmation_requested",
    title: "Please confirm your shift",
    body: `${shift.title} · ${when} · ${facilityName}`,
    emailSubject: `BrassHR: Confirm your ${shift.title} shift`,
    link: WORKER_SCHEDULE_PORTAL_LINK,
  });
}

export async function confirmWorkerScheduleShift(
  supabase: SupabaseClient,
  tenantId: string,
  employmentWorkerId: string,
  shiftId: string,
): Promise<EmployeeScheduleShift> {
  const id = shiftId.trim();
  if (!id) throw new Error("Shift id is required.");
  const { data: existing, error } = await withShiftColumns((columns) =>
    supabase
      .from("employee_schedule_shifts")
      .select(columns)
      .eq("tenant_id", tenantId)
      .eq("id", id)
      .maybeSingle(),
  );
  if (error) throw error;
  const row = existing as ShiftRow | null;
  if (!row || row.worker_id !== employmentWorkerId) throw new Error("Shift not found.");
  if (row.is_published === false) throw new Error("This shift is not published yet.");
  if ((row.status ?? "unconfirmed") === "confirmed") {
    const names = await resolveFacilityAndDepartmentNames(supabase, tenantId, row.facility_id, row.department_id);
    return mapShift(row, names.facilityName, names.departmentName);
  }
  if ((row.status ?? "unconfirmed") !== "unconfirmed") {
    throw new Error("Only an unconfirmed shift can be confirmed.");
  }
  return transitionEmployeeScheduleShiftStatus(supabase, tenantId, id, "confirm");
}

export async function deleteEmployeeScheduleShift(supabase: SupabaseClient, tenantId: string, shiftId: string): Promise<boolean> {
  const { data: existing } = await supabase
    .from("employee_schedule_shifts")
    .select("id, title, facility_id, department_id, work_date, worker_id")
    .eq("tenant_id", tenantId)
    .eq("id", shiftId)
    .maybeSingle();
  const { data, error } = await supabase.from("employee_schedule_shifts").delete()
    .eq("tenant_id", tenantId).eq("id", shiftId).select("id").maybeSingle();
  if (error) throw error;
  if (data?.id && existing) {
    await recordScheduleChange(supabase, tenantId, {
      shiftId: null,
      changeType: "removed",
      summary: `Removed ${existing.title}`,
      facilityId: existing.facility_id,
      departmentId: existing.department_id,
      workDate: existing.work_date,
      previousWorkerId: existing.worker_id,
    });
  }
  return Boolean(data?.id);
}
