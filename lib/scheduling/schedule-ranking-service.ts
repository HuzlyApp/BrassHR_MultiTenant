import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysToIsoDate, timeOffOverlapsShift } from "@/lib/scheduling/employee-schedule";
import { getTenantCategory } from "@/lib/tenant/tenant-category";
import { loadTenantTimeOff, loadScheduledTimeOff } from "@/lib/scheduling/time-off-service";
import {
  loadEmployeeScheduleWeek,
  loadWeekAvailability,
} from "@/lib/scheduling/employee-schedule-service";
import { loadTenantSchedulingEligibilityData } from "@/lib/scheduling/eligibility-service";
import { loadTenantSchedulingRules } from "@/lib/scheduling/scheduling-rules";
import {
  milesBetween,
  rankWorkersForShift,
  type MatchOffRecord,
  type RankedWorkerMatch,
} from "@/lib/scheduling/schedule-match";
import { positionAbbreviation } from "@/lib/scheduling/schedule-coverage";

export type ShiftEligibilityPayload = {
  shiftId: string;
  position: string;
  positionLabel: string;
  poolLabel: string;
  isSmb: boolean;
  matches: Array<
    Omit<RankedWorkerMatch, "conflict" | "employee"> & {
      conflict: boolean;
      conflictLabel: string | null;
      employee: {
        id: string;
        name: string;
        jobRole: string;
        reliabilityScore: number;
        attendanceScore: number;
      };
    }
  >;
};

function weekBounds(workDate: string): { start: string; end: string } {
  const [year, month, day] = workDate.slice(0, 10).split("-").map(Number);
  const utc = new Date(Date.UTC(year, (month || 1) - 1, day || 1));
  const weekday = utc.getUTCDay();
  const start = addDaysToIsoDate(workDate.slice(0, 10), -weekday);
  return { start, end: addDaysToIsoDate(start, 6) };
}

function coord(value: unknown): number | null {
  const num = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(num) ? num : null;
}

async function loadOffRecords(
  supabase: SupabaseClient,
  tenantId: string,
  start: string,
  end: string
): Promise<MatchOffRecord[]> {
  const scheduledPromise = loadScheduledTimeOff(supabase, tenantId, start, end);
  const timeOffRows: Array<{
    id: string;
    worker_id: string;
    off_type?: string;
    start_date: string;
    end_date: string;
    all_day?: boolean | null;
    start_time?: string | null;
    end_time?: string | null;
  }> = [];
  for (let page = 1; page <= 20; page += 1) {
    const batch = await loadTenantTimeOff(supabase, tenantId, {
      date_from: start,
      date_to: end,
      page,
      limit: 100,
    });
    timeOffRows.push(...((batch.records ?? []) as typeof timeOffRows));
    if ((batch.records ?? []).length < 100) break;
  }
  const scheduled = await scheduledPromise;
  const rows = [...timeOffRows, ...scheduled] as Array<{
    id: string;
    worker_id: string;
    off_type?: string;
    start_date: string;
    end_date: string;
    all_day?: boolean | null;
    start_time?: string | null;
    end_time?: string | null;
  }>;
  return rows.map((row) => ({
    id: row.id,
    workerId: row.worker_id,
    offType: row.off_type,
    startDate: String(row.start_date).slice(0, 10),
    endDate: String(row.end_date).slice(0, 10),
    allDay: row.all_day !== false,
    startTime: row.start_time ? String(row.start_time).slice(0, 5) : null,
    endTime: row.end_time ? String(row.end_time).slice(0, 5) : null,
  }));
}

export async function loadShiftEligibility(
  supabase: SupabaseClient,
  tenantId: string,
  shiftId: string
): Promise<ShiftEligibilityPayload> {
  const { data: shiftRow, error: shiftError } = await supabase
    .from("employee_schedule_shifts")
    .select("id, worker_id, facility_id, department_id, work_date, start_time, end_time, title, status, callout_by, unpaid_break_minutes")
    .eq("tenant_id", tenantId)
    .eq("id", shiftId)
    .maybeSingle();
  if (shiftError) throw shiftError;
  if (!shiftRow) throw new Error("Shift not found.");

  const workDate = String(shiftRow.work_date).slice(0, 10);
  const week = weekBounds(workDate);
  const [category, weekData, eligibility] = await Promise.all([
    getTenantCategory(supabase, tenantId),
    loadEmployeeScheduleWeek(supabase, tenantId, week.start, week.end, null, "full"),
    loadTenantSchedulingEligibilityData(supabase, tenantId),
  ]);
  const isSmb = category === "SMB";
  const shift =
    weekData.shifts.find((item) => item.id === shiftId) ??
    ({
      id: shiftRow.id,
      workerId: shiftRow.worker_id ?? "",
      workDate,
      startTime: shiftRow.start_time,
      endTime: shiftRow.end_time,
      title: shiftRow.title,
      facilityId: shiftRow.facility_id,
      facility: "Location",
      departmentId: shiftRow.department_id,
      department: null,
      ratePerHour: null,
      notes: null,
      status: shiftRow.status ?? (shiftRow.worker_id ? "confirmed" : "open"),
      calloutBy: shiftRow.callout_by ?? null,
      unpaidBreakMinutes: shiftRow.unpaid_break_minutes ?? 0,
    } as const);

  const workerIds = weekData.employees.map((employee) => employee.id);
  const candidateIds = weekData.employees
    .map((employee) => employee.profileId)
    .filter((id): id is string => Boolean(id));

  const [availability, offRecords, facilityResult, applicantResult] = await Promise.all([
    weekData.availability?.length
      ? Promise.resolve(weekData.availability)
      : loadWeekAvailability(supabase, tenantId, workerIds, week.start, week.end),
    loadOffRecords(supabase, tenantId, workDate, workDate),
    shift.facilityId
      ? supabase
          .from("facility")
          .select("id, client_id, lat, lng")
          .eq("tenant_id", tenantId)
          .eq("id", shift.facilityId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    candidateIds.length
      ? supabase.from("worker").select("id, lat, lng").eq("tenant_id", tenantId).in("id", candidateIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (facilityResult.error) throw facilityResult.error;
  if (applicantResult.error) throw applicantResult.error;

  const facility = facilityResult.data as { client_id?: string | null; lat?: unknown; lng?: unknown } | null;
  const coordsByCandidate = new Map(
    ((applicantResult.data ?? []) as Array<{ id: string; lat?: unknown; lng?: unknown }>).map((row) => [
      row.id,
      { lat: coord(row.lat), lng: coord(row.lng) },
    ])
  );
  const facilityLat = coord(facility?.lat);
  const facilityLng = coord(facility?.lng);
  const distanceMilesByWorkerId = new Map<string, number | null>();
  for (const employee of weekData.employees) {
    const home = employee.profileId ? coordsByCandidate.get(employee.profileId) : undefined;
    distanceMilesByWorkerId.set(
      employee.id,
      milesBetween(home?.lat, home?.lng, facilityLat, facilityLng)
    );
  }

  const employees = weekData.employees.map((employee) => ({
    ...employee,
    qualifications: employee.qualifications ?? eligibility.qualificationsByWorkerId.get(employee.id),
    credentials: employee.credentials ?? eligibility.credentialsByWorkerId.get(employee.id),
  }));

  const rules = await loadTenantSchedulingRules(supabase, tenantId).catch(() => null);
  const ranked = rankWorkersForShift({
    shift,
    employees,
    shifts: weekData.shifts,
    offRecords,
    availability,
    isSmb,
    facilityClientId: facility?.client_id ?? null,
    requiredCredentials: eligibility.requiredCredentials,
    distanceMilesByWorkerId,
    requireApprovedCredentials: rules?.requireApprovedCredentials !== false,
    availabilityFeedsAutoFill: rules?.availabilityFeedsAutoFill !== false,
  });

  const position = shift.title?.trim() || "Shift";
  return {
    shiftId,
    position,
    positionLabel: positionAbbreviation(position) || position,
    poolLabel: isSmb ? "your team" : "agency pool",
    isSmb,
    matches: ranked.map((match) => ({
      ...match,
      conflict: Boolean(match.conflict),
      conflictLabel: match.conflict
        ? `${match.conflict.startTime.slice(0, 5)}–${match.conflict.endTime.slice(0, 5)}`
        : null,
      employee: {
        id: match.employee.id,
        name: match.employee.name,
        jobRole: match.employee.jobRole,
        reliabilityScore: match.employee.reliabilityScore ?? 80,
        attendanceScore: match.employee.attendanceScore ?? 80,
      },
    })),
  };
}

export async function workerTimeOffReason(
  supabase: SupabaseClient,
  tenantId: string,
  workerId: string,
  workDate: string,
  startTime?: string,
  endTime?: string,
): Promise<string | null> {
  const records = await loadOffRecords(supabase, tenantId, workDate, workDate);
  const { data: worker } = await supabase
    .from("workers")
    .select("id, candidate_id")
    .eq("tenant_id", tenantId)
    .eq("id", workerId)
    .maybeSingle();
  const ids = new Set([workerId, worker?.candidate_id].filter(Boolean));
  const hit = records.find((record) => {
    if (!ids.has(record.workerId)) return false;
    if (!startTime || !endTime) return true;
    return timeOffOverlapsShift(record, { workDate, startTime, endTime });
  });
  return hit ? hit.offType || "Time off" : null;
}
