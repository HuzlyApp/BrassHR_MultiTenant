import type { SupabaseClient } from "@supabase/supabase-js";
import { addEasternDays, easternDateString } from "@/lib/datetime/eastern";
import { listPendingSchedulingCredentialReviews } from "@/lib/scheduling/credential-review-queue";
import { loadEmployeeScheduleWeek, loadWeekAvailability } from "@/lib/scheduling/employee-schedule-service";
import { computeScheduleAttentionItems } from "@/lib/scheduling/schedule-coverage";
import { loadScheduledTimeOff, loadTenantTimeOff } from "@/lib/scheduling/time-off-service";
import { loadAvailabilityKeeps } from "@/lib/scheduling/schedule-admin-service";
import {
  resolveScheduleManagerScope,
  resolveScopedWorkerIds,
  type ScheduleLocationScope,
} from "@/lib/scheduling/schedule-manager-scope";

export type DashboardNeedsSummary = {
  scheduleAttentionCount: number;
  timekeepingExceptionsCount: number;
  credentialReviewsCount: number;
  timeOffRequestsCount: number;
  unreadActivityCount: number;
};

async function countScheduleAttention(
  supabase: SupabaseClient,
  tenantId: string,
  todayDate: string,
  windowEnd: string,
  managerScope: ScheduleLocationScope,
): Promise<number> {
  if (managerScope.isScoped && managerScope.facilityIds.length === 0) return 0;
  const week = await loadEmployeeScheduleWeek(
    supabase,
    tenantId,
    todayDate,
    windowEnd,
    null,
    "full",
    managerScope.isScoped ? managerScope.facilityIds : null,
    managerScope.isScoped ? managerScope : null,
  );
  const workerIds = week.employees.map((employee) => employee.id);
  const [availability, tenantOff, scheduledOff, keeps] = await Promise.all([
    week.availability?.length
      ? Promise.resolve(week.availability)
      : loadWeekAvailability(supabase, tenantId, workerIds, todayDate, windowEnd),
    loadTenantTimeOff(supabase, tenantId, {
      date_from: todayDate,
      date_to: windowEnd,
      page: 1,
      limit: 100,
    }).then((result) => result.records).catch(() => []),
    loadScheduledTimeOff(supabase, tenantId, todayDate, windowEnd).catch(() => []),
    loadAvailabilityKeeps(
      supabase,
      tenantId,
      week.shifts.map((shift) => shift.id),
    ).catch(() => []),
  ]);
  const offRecords = [...tenantOff, ...scheduledOff].map((row) => ({
    workerId: String((row as { worker_id?: string }).worker_id ?? ""),
    startDate: String((row as { start_date?: string }).start_date ?? "").slice(0, 10),
    endDate: String((row as { end_date?: string }).end_date ?? "").slice(0, 10),
    allDay: (row as { all_day?: boolean | null }).all_day !== false,
    startTime: (row as { start_time?: string | null }).start_time
      ? String((row as { start_time?: string | null }).start_time).slice(0, 5)
      : null,
    endTime: (row as { end_time?: string | null }).end_time
      ? String((row as { end_time?: string | null }).end_time).slice(0, 5)
      : null,
    offType: (row as { off_type?: string | null }).off_type ?? undefined,
  }));
  return computeScheduleAttentionItems({
    shifts: week.shifts,
    employees: week.employees,
    offRecords,
    availability,
    availabilityKeeps: keeps,
  }).length;
}

async function countTimekeepingExceptions(
  supabase: SupabaseClient,
  tenantId: string,
  windowStart: string,
  todayDate: string,
  managerScope: ScheduleLocationScope,
): Promise<number> {
  if (managerScope.isScoped && managerScope.facilityIds.length === 0) return 0;

  let shiftQuery = supabase
    .from("employee_schedule_shifts")
    .select("id, worker_id, facility_id, work_date")
    .eq("tenant_id", tenantId)
    .gte("work_date", windowStart)
    .lte("work_date", todayDate)
    .not("worker_id", "is", null)
    .limit(1000);
  let logQuery = supabase
    .from("applicant_attendance_logs")
    .select("id, worker_id, attendance_date, status, clock_in_at, clock_out_at")
    .eq("tenant_id", tenantId)
    .gte("attendance_date", windowStart)
    .lte("attendance_date", todayDate)
    .limit(1000);

  if (managerScope.isScoped) {
    const scopedWorkers = await resolveScopedWorkerIds(supabase, tenantId, managerScope);
    const workerIds = scopedWorkers
      ? Array.from(new Set([...scopedWorkers.candidateWorkerIds, ...scopedWorkers.employmentWorkerIds]))
      : [];
    if (workerIds.length === 0) return 0;
    shiftQuery = shiftQuery.in("facility_id", managerScope.facilityIds);
    logQuery = logQuery.in("worker_id", workerIds);
  }

  const [shiftRes, logRes] = await Promise.all([shiftQuery, logQuery]);
  if (shiftRes.error || logRes.error) return 0;

  const shifts = (shiftRes.data ?? []) as Array<{ worker_id?: string | null; work_date?: string | null }>;
  const logs = (logRes.data ?? []) as Array<{
    worker_id?: string | null;
    attendance_date?: string | null;
    clock_in_at?: string | null;
    clock_out_at?: string | null;
  }>;
  const employmentIds = [...new Set(shifts.map((row) => row.worker_id).filter(Boolean))] as string[];
  const { data: workerRows } =
    employmentIds.length > 0
      ? await supabase.from("workers").select("id, candidate_id").eq("tenant_id", tenantId).in("id", employmentIds)
      : { data: [] as Array<{ id: string; candidate_id: string | null }> };
  const candidateByEmployment = new Map(
    ((workerRows ?? []) as Array<{ id: string; candidate_id?: string | null }>).map((row) => [
      String(row.id),
      row.candidate_id ? String(row.candidate_id) : String(row.id),
    ]),
  );

  const logsByPersonDate = new Map<string, typeof logs>();
  for (const log of logs) {
    const key = `${log.worker_id ?? ""}|${String(log.attendance_date ?? "").slice(0, 10)}`;
    const bucket = logsByPersonDate.get(key) ?? [];
    bucket.push(log);
    logsByPersonDate.set(key, bucket);
  }

  let count = 0;
  const matchedLogIds = new Set<string>();
  for (const shift of shifts) {
    const workDate = String(shift.work_date ?? "").slice(0, 10);
    const employmentId = shift.worker_id ? String(shift.worker_id) : "";
    const candidateId = candidateByEmployment.get(employmentId) ?? employmentId;
    const key = `${candidateId}|${workDate}`;
    const bucket = logsByPersonDate.get(key) ?? [];
    const log = bucket.shift();
    if (log) {
      matchedLogIds.add(`${log.worker_id}|${log.attendance_date}|${log.clock_in_at}`);
      if (log.clock_in_at && !log.clock_out_at && workDate < todayDate) count += 1;
    } else if (workDate && workDate <= todayDate) {
      count += 1;
    }
  }
  for (const log of logs) {
    const stamp = `${log.worker_id}|${log.attendance_date}|${log.clock_in_at}`;
    if (matchedLogIds.has(stamp)) continue;
    const date = String(log.attendance_date ?? "").slice(0, 10);
    if (log.clock_in_at && !log.clock_out_at && date && date < todayDate) count += 1;
  }
  return count;
}

async function countPendingTimeOffRequests(
  supabase: SupabaseClient,
  tenantId: string,
  managerScope: ScheduleLocationScope,
): Promise<number> {
  if (managerScope.isScoped && managerScope.facilityIds.length === 0) return 0;
  let query = supabase
    .from("worker_requests")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("request_type", "time_off")
    .eq("status", "pending");
  if (managerScope.isScoped) {
    const scopedWorkers = await resolveScopedWorkerIds(supabase, tenantId, managerScope);
    const workerIds = scopedWorkers
      ? Array.from(new Set([...scopedWorkers.candidateWorkerIds, ...scopedWorkers.employmentWorkerIds]))
      : [];
    if (workerIds.length === 0) return 0;
    query = query.in("worker_id", workerIds);
  }
  const { count, error } = await query;
  if (error) return 0;
  return count ?? 0;
}

async function countUnreadActivity(
  supabase: SupabaseClient,
  tenantId: string,
  userId: string,
): Promise<number> {
  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("user_id", userId)
    .eq("in_app_enabled", true)
    .eq("is_read", false);
  if (error) return 0;
  return count ?? 0;
}

export async function loadDashboardNeedsSummary(
  supabase: SupabaseClient,
  tenantId: string,
  userId: string,
  role = "admin",
  godAdmin = false,
): Promise<DashboardNeedsSummary> {
  const now = new Date();
  const todayDate = easternDateString(now);
  const windowEnd = easternDateString(addEasternDays(now, 6));
  const windowStart = easternDateString(addEasternDays(now, -6));

  const managerScope = await resolveScheduleManagerScope(
    supabase,
    { userId, role, godAdmin },
    tenantId,
  );

  const [
    scheduleAttentionCount,
    credentialReviews,
    timekeepingExceptionsCount,
    timeOffRequestsCount,
    unreadActivityCount,
  ] = await Promise.all([
    countScheduleAttention(supabase, tenantId, todayDate, windowEnd, managerScope).catch(() => 0),
    listPendingSchedulingCredentialReviews(supabase, tenantId, managerScope).catch(() => []),
    countTimekeepingExceptions(supabase, tenantId, windowStart, todayDate, managerScope),
    countPendingTimeOffRequests(supabase, tenantId, managerScope),
    countUnreadActivity(supabase, tenantId, userId),
  ]);

  return {
    scheduleAttentionCount: scheduleAttentionCount + credentialReviews.length,
    timekeepingExceptionsCount,
    credentialReviewsCount: credentialReviews.length,
    timeOffRequestsCount,
    unreadActivityCount,
  };
}

