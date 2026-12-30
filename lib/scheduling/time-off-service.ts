import type { SupabaseClient } from "@supabase/supabase-js";
import { timeOffOverlapsShift } from "./employee-schedule";
import { recordScheduleChange } from "./employee-schedule-service";
import {
  assertFacilityInScope,
  isFacilityAllowedByScope,
  type ScheduleLocationScope,
} from "./schedule-manager-scope";
import { OFF_TYPES, SchedulingError, type WhoIsOffQuery } from "./v1-contract";

export function offTypeFromShiftTitle(title: string): (typeof OFF_TYPES)[number] | null {
  const name = title.trim().toLowerCase().replace(/\s*\(pto\)$/, "").trim();
  if (name === "pto" || name === "paid time off") return name === "pto" ? "Personal Leave" : "Vacation";
  if (name === "sick") return "Sick Leave";
  if (name === "personal") return "Personal Leave";
  if (name === "unpaid leave") return "Unpaid";
  return OFF_TYPES.find((type) => type.toLowerCase() === name) ?? null;
}

export async function loadScheduledTimeOff(supabase: SupabaseClient, tenantId: string, start: string, end: string, facilityId?: string, offType?: string) {
  let query = supabase.from("employee_schedule_shifts")
    .select("id,worker_id,facility_id,work_date,title,worker:workers!worker_id(first_name,last_name,job_role,candidate_id),facility(name)")
    .eq("tenant_id", tenantId).eq("worker.tenant_id", tenantId).eq("facility.tenant_id", tenantId)
    .gte("work_date", start).lte("work_date", end).limit(1000);
  if (facilityId) query = query.eq("facility_id", facilityId);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []).flatMap((row) => {
    const type = offTypeFromShiftTitle(String(row.title ?? ""));
    if (!row.worker_id || !type || (offType && type !== offType)) return [];
    const worker = Array.isArray(row.worker) ? row.worker[0] : row.worker;
    return [{ id: `schedule-${row.id}`, worker_id: worker?.candidate_id || row.worker_id,
      facility_id: row.facility_id, off_type: type, start_date: row.work_date, end_date: row.work_date,
      all_day: true, start_time: null, end_time: null, notes: null,
      days: 1, worker: worker ?? null, facility: row.facility }];
  });
}

const BASE_TIME_OFF_COLS =
  "id,worker_id,facility_id,off_type,start_date,end_date,days,source_request_id,worker!inner(id,first_name,last_name,job_role,department_id),facility(name)";
const EXTENDED_TIME_OFF_COLS =
  "id,worker_id,facility_id,off_type,start_date,end_date,all_day,start_time,end_time,notes,days,source_request_id,worker!inner(id,first_name,last_name,job_role,department_id),facility(name)";

export type TenantTimeOffRow = {
  id: string;
  worker_id: string;
  facility_id: string | null;
  off_type: string;
  start_date: string;
  end_date: string;
  all_day?: boolean | null;
  start_time?: string | null;
  end_time?: string | null;
  notes?: string | null;
  days: number | null;
  source_request_id?: string | null;
  worker:
    | {
        id?: string;
        first_name: string | null;
        last_name: string | null;
        job_role: string | null;
        department_id?: string | null;
      }
    | Array<{
        id?: string;
        first_name: string | null;
        last_name: string | null;
        job_role: string | null;
        department_id?: string | null;
      }>
    | null;
  facility: { name: string | null } | Array<{ name: string | null }> | null;
};

export function tenantTimeOffQuery(supabase: SupabaseClient, tenantId: string, includePartialColumns = false) {
  const columns: string = includePartialColumns ? EXTENDED_TIME_OFF_COLS : BASE_TIME_OFF_COLS;
  return supabase.from("worker_time_off").select<string, TenantTimeOffRow>(
    columns,
    { count: "exact" },
  ).eq("tenant_id", tenantId).eq("worker.tenant_id", tenantId).eq("facility.tenant_id", tenantId);
}

/** Existing leave blocks are already effective; pending requests are not stored here. */
export async function loadTenantTimeOff(supabase: SupabaseClient, tenantId: string, query: WhoIsOffQuery) {
  const run = (includePartial: boolean) => {
    let db = tenantTimeOffQuery(supabase, tenantId, includePartial)
      .lte("start_date", query.date_to).gte("end_date", query.date_from);
    if (query.facility_id) db = db.eq("facility_id", query.facility_id);
    if (query.department_id) db = db.eq("worker.department_id", query.department_id);
    if (query.off_type && query.off_type !== "Holiday") db = db.eq("off_type", query.off_type);
    return db.order("start_date").order("id")
      .range((query.page - 1) * query.limit, query.page * query.limit - 1);
  };
  if (query.off_type === "Holiday") return { records: [], total: 0, page: query.page, limit: query.limit };
  let { data, error, count } = await run(true);
  if (error && /all_day|start_time|end_time|notes|does not exist|schema cache/i.test(String(error.message ?? ""))) {
    ({ data, error, count } = await run(false));
  }
  if (error) throw error;
  return { records: data ?? [], total: count ?? 0, page: query.page, limit: query.limit };
}

export type AdminTimeOffInput = {
  workerId: string;
  offType: (typeof OFF_TYPES)[number];
  startDate: string;
  endDate: string;
  allDay: boolean;
  startTime?: string | null;
  endTime?: string | null;
  notes?: string | null;
  facilityId?: string | null;
};

type ResolvedWorkerScope = {
  employmentWorkerId: string | null;
  profileWorkerId: string;
  fullName: string;
};

export async function resolveTimeOffWorkerScope(
  supabase: SupabaseClient,
  tenantId: string,
  workerId: string,
): Promise<ResolvedWorkerScope> {
  const { data: employmentRow, error: employmentError } = await supabase
    .from("workers")
    .select("id, candidate_id, first_name, last_name")
    .eq("tenant_id", tenantId)
    .or(`id.eq.${workerId},candidate_id.eq.${workerId}`)
    .limit(1)
    .maybeSingle();
  if (employmentError) throw employmentError;

  if (employmentRow?.candidate_id) {
    const fullName = `${employmentRow.first_name ?? ""} ${employmentRow.last_name ?? ""}`.trim() || "Worker";
    return {
      employmentWorkerId: String(employmentRow.id),
      profileWorkerId: String(employmentRow.candidate_id),
      fullName,
    };
  }

  const { data: profileRow, error: profileError } = await supabase
    .from("worker")
    .select("id, first_name, last_name")
    .eq("tenant_id", tenantId)
    .eq("id", workerId)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!profileRow) {
    throw new SchedulingError("Worker not found in this organization.", "NOT_FOUND", 404);
  }
  const fullName = `${profileRow.first_name ?? ""} ${profileRow.last_name ?? ""}`.trim() || "Worker";
  return {
    employmentWorkerId: employmentRow ? String(employmentRow.id) : null,
    profileWorkerId: String(profileRow.id),
    fullName,
  };
}

type ConflictingShiftRow = {
  id: string;
  work_date: string;
  start_time: string;
  end_time: string;
  title: string;
  facility_id: string | null;
  department_id: string | null;
  status: string | null;
};

async function previewConflictsForScope(
  supabase: SupabaseClient,
  tenantId: string,
  scope: ResolvedWorkerScope,
  input: Pick<AdminTimeOffInput, "startDate" | "endDate" | "allDay" | "startTime" | "endTime">,
  managerScope?: ScheduleLocationScope,
) {
  if (!scope.employmentWorkerId) {
    return { workerName: scope.fullName, conflictCount: 0, shifts: [] as ConflictingShiftRow[] };
  }
  if (managerScope?.isScoped && managerScope.facilityIds.length === 0) {
    return { workerName: scope.fullName, conflictCount: 0, shifts: [] as ConflictingShiftRow[] };
  }
  const { data, error } = await supabase
    .from("employee_schedule_shifts")
    .select("id, work_date, start_time, end_time, title, facility_id, department_id, status")
    .eq("tenant_id", tenantId)
    .eq("worker_id", scope.employmentWorkerId)
    .gte("work_date", input.startDate)
    .lte("work_date", input.endDate)
    .in("status", ["confirmed", "unconfirmed"]);
  if (error) throw error;

  const overlapping = ((data ?? []) as ConflictingShiftRow[]).filter((shift) => {
    if (managerScope?.isScoped && !isFacilityAllowedByScope(managerScope, shift.facility_id)) {
      return false;
    }
    return timeOffOverlapsShift(
      {
        startDate: input.startDate,
        endDate: input.endDate,
        allDay: input.allDay,
        startTime: input.startTime ?? null,
        endTime: input.endTime ?? null,
      },
      {
        workDate: String(shift.work_date).slice(0, 10),
        startTime: String(shift.start_time).slice(0, 5),
        endTime: String(shift.end_time).slice(0, 5),
      },
    );
  });
  return {
    workerName: scope.fullName,
    conflictCount: overlapping.length,
    shifts: overlapping,
  };
}

export async function previewTimeOffShiftConflicts(
  supabase: SupabaseClient,
  tenantId: string,
  input: Pick<AdminTimeOffInput, "workerId" | "startDate" | "endDate" | "allDay" | "startTime" | "endTime">,
  managerScope?: ScheduleLocationScope,
) {
  const scope = await resolveTimeOffWorkerScope(supabase, tenantId, input.workerId);
  return previewConflictsForScope(supabase, tenantId, scope, input, managerScope);
}

export async function releaseConflictingShiftsForTimeOff(
  supabase: SupabaseClient,
  tenantId: string,
  input: Pick<AdminTimeOffInput, "workerId" | "startDate" | "endDate" | "allDay" | "startTime" | "endTime">,
  existingScope?: ResolvedWorkerScope,
  managerScope?: ScheduleLocationScope,
) {
  const scope = existingScope ?? (await resolveTimeOffWorkerScope(supabase, tenantId, input.workerId));
  const conflictSummary = await previewConflictsForScope(supabase, tenantId, scope, input, managerScope);
  const releasedShiftIds: string[] = [];

  if (conflictSummary.shifts.length > 0 && scope.employmentWorkerId) {
    const idsToRelease = conflictSummary.shifts.map((shift) => shift.id);
    const { error: releaseError } = await supabase
      .from("employee_schedule_shifts")
      .update({
        worker_id: null,
        status: "open",
        confirmed_at: null,
        confirmation_requested_at: null,
        is_dirty: true,
        is_published: false,
      })
      .eq("tenant_id", tenantId)
      .eq("worker_id", scope.employmentWorkerId)
      .in("id", idsToRelease);
    if (releaseError) throw releaseError;
    releasedShiftIds.push(...idsToRelease);

    const first = conflictSummary.shifts[0];
    const n = idsToRelease.length;
    await recordScheduleChange(supabase, tenantId, {
      shiftId: first.id,
      changeType: "unassigned",
      summary: `Unassigned ${scope.fullName} from ${n} shift${n === 1 ? "" : "s"} (time off)`,
      facilityId: first.facility_id,
      departmentId: first.department_id,
      workDate: String(first.work_date).slice(0, 10),
      previousWorkerId: scope.employmentWorkerId,
    });
  }

  return { scope, releasedShiftIds };
}

export async function createAdminTimeOff(
  supabase: SupabaseClient,
  tenantId: string,
  actorUserId: string,
  input: AdminTimeOffInput,
  managerScope?: ScheduleLocationScope,
) {
  if (managerScope?.isScoped && input.facilityId) {
    assertFacilityInScope(managerScope, input.facilityId);
  }
  const scope = await resolveTimeOffWorkerScope(supabase, tenantId, input.workerId);
  if (!input.allDay) {
    if (!input.startTime || !input.endTime || input.endTime <= input.startTime) {
      throw new SchedulingError("End time must be after start time for partial-day time off.", "VALIDATION_ERROR", 422);
    }
  }

  let facilityId = input.facilityId ?? null;
  if (!facilityId && managerScope?.isScoped && managerScope.facilityIds.length === 1) {
    facilityId = managerScope.facilityIds[0];
  }
  if (!facilityId && managerScope?.isScoped && managerScope.facilityIds.length !== 1) {
    throw new SchedulingError("Select an assigned location for this time off.", "FORBIDDEN", 403);
  }
  if (facilityId) {
    const { data: fac } = await supabase
      .from("facility")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("id", facilityId)
      .maybeSingle();
    if (!fac) facilityId = null;
  }

  const basePayload = {
    tenant_id: tenantId,
    worker_id: scope.profileWorkerId,
    facility_id: facilityId,
    off_type: input.offType,
    start_date: input.startDate,
    end_date: input.endDate,
    notes: input.notes?.trim() ? input.notes.trim().slice(0, 500) : null,
  };

  let insertResult = await supabase
    .from("worker_time_off")
    .insert({
      ...basePayload,
      all_day: input.allDay,
      start_time: input.allDay ? null : input.startTime ?? null,
      end_time: input.allDay ? null : input.endTime ?? null,
      created_by: actorUserId,
    })
    .select("id, worker_id, off_type, start_date, end_date, all_day, start_time, end_time, notes")
    .single();

  if (
    insertResult.error &&
    /all_day|start_time|end_time|created_by|does not exist|schema cache/i.test(String(insertResult.error.message ?? ""))
  ) {
    if (!input.allDay) {
      throw new SchedulingError(
        "Partial-day time off requires the latest database migration.",
        "MIGRATION_REQUIRED",
        422,
      );
    }
    insertResult = await supabase
      .from("worker_time_off")
      .insert(basePayload)
      .select("id, worker_id, off_type, start_date, end_date, notes")
      .single();
  }
  if (insertResult.error) throw insertResult.error;

  const { releasedShiftIds } = await releaseConflictingShiftsForTimeOff(supabase, tenantId, input, scope, managerScope);

  const { notifyWorkersMultiChannel, WORKER_SCHEDULE_PORTAL_LINK } = await import("./schedule-notifications");
  const dateRange = input.startDate === input.endDate ? input.startDate : `${input.startDate} to ${input.endDate}`;
  await notifyWorkersMultiChannel(supabase, {
    tenantId,
    candidateIds: [scope.profileWorkerId],
    employmentWorkerIds: scope.employmentWorkerId ? [scope.employmentWorkerId] : [],
    type: "time_off_scheduled",
    title: `${input.offType} scheduled`,
    body: `Time off recorded for ${dateRange}${releasedShiftIds.length ? ` (${releasedShiftIds.length} conflicting shift${releasedShiftIds.length === 1 ? "" : "s"} released)` : ""}.`,
    link: WORKER_SCHEDULE_PORTAL_LINK,
  });

  const row = insertResult.data as {
    id: string;
    worker_id: string;
    off_type: string;
    start_date: string;
    end_date: string;
    all_day?: boolean | null;
    start_time?: string | null;
    end_time?: string | null;
    notes?: string | null;
  };

  return {
    timeOff: {
      id: String(row.id),
      workerId: String(row.worker_id),
      offType: row.off_type,
      startDate: String(row.start_date).slice(0, 10),
      endDate: String(row.end_date).slice(0, 10),
      allDay: row.all_day !== false,
      startTime: row.start_time ? String(row.start_time).slice(0, 5) : null,
      endTime: row.end_time ? String(row.end_time).slice(0, 5) : null,
      notes: row.notes ?? null,
    },
    workerName: scope.fullName,
    releasedCount: releasedShiftIds.length,
    releasedShiftIds,
  };
}
