import type { SupabaseClient } from "@supabase/supabase-js";
import { applicantDisplayName } from "@/lib/interviews/format";
import { PUBLIC_ACCEPTING_JOB_STATUS_QUERY } from "@/lib/jobs/types";
import { emptyWorkerStatusMetrics, fetchWorkerStatusMetrics } from "@/lib/dashboard/worker-status-metrics";
import { loadDashboardNeedsSummary, type DashboardNeedsSummary } from "@/lib/dashboard/needs-attention-widget";
import {
  addEasternDays,
  easternDateString,
  easternHour,
  easternWeekdayIndex,
  formatEastern,
} from "@/lib/datetime/eastern";

/** SMB owner dashboard payload. Staffing tenants keep `/api/admin/dashboard-overview`. */

export type SmbTrendMetric = { value: number; changePct: number | null };

export type SmbOpenJobsGroup = { key: string; department: string; location: string; count: number };

const OPEN_JOBS_GROUP_LIMIT = 7;

/** Group open jobs by department + location, largest first. Blank values read "No department" / "No location". */
export function groupOpenJobsByDepartmentLocation(
  jobs: ReadonlyArray<{ department?: string | null; facility_name?: string | null; location?: string | null }>
): SmbOpenJobsGroup[] {
  const groups = new Map<string, SmbOpenJobsGroup>();
  for (const job of jobs) {
    const department = job.department?.trim() || "No department";
    const location = job.facility_name?.trim() || job.location?.trim() || "No location";
    const key = `${department.toLowerCase()}|${location.toLowerCase()}`;
    const group = groups.get(key) ?? { key, department, location, count: 0 };
    group.count += 1;
    groups.set(key, group);
  }
  return Array.from(groups.values())
    .sort((a, b) => b.count - a.count || a.department.localeCompare(b.department) || a.location.localeCompare(b.location))
    .slice(0, OPEN_JOBS_GROUP_LIMIT);
}

/** New Candidates KPI: recent applicant profiles that have not converted to Workers. */
export async function countSmbNewCandidatesCreatedBetween(
  supabase: SupabaseClient,
  tenantId: string,
  startIso: string,
  endIso: string
): Promise<number> {
  const [{ data: rows, error }, { data: converted, error: convertedError }] = await Promise.all([
    supabase
      .from("worker")
      .select("id, status")
      .eq("tenant_id", tenantId)
      .gte("created_at", startIso)
      .lte("created_at", endIso),
    supabase.from("workers").select("candidate_id").eq("tenant_id", tenantId),
  ]);
  if (error) throw error;
  if (convertedError) throw convertedError;
  const convertedIds = new Set(
    (converted ?? [])
      .map((row) => String(row.candidate_id ?? "").trim())
      .filter(Boolean)
  );
  return (rows ?? []).filter((row) => {
    const id = String(row.id ?? "").trim();
    const status = String(row.status ?? "").trim().toLowerCase();
    return Boolean(id) && status !== "converted" && !convertedIds.has(id);
  }).length;
}

export type SmbActivityKind = "attendance" | "recruitment" | "announcement" | "schedule" | "time_off";

export type SmbActivityItem = {
  id: string;
  kind: SmbActivityKind;
  title: string;
  subtitle: string;
  agoLabel: string;
  href: string;
  at: string;
};

export type SmbEventKind = "holiday" | "interview" | "time_off";

export type SmbEventItem = {
  id: string;
  kind: SmbEventKind;
  title: string;
  subtitle: string;
  date: string;
  dateLabel: string;
  isToday: boolean;
  href: string;
};

/** FSD H3 / 4.3: a person still waiting on onboarding (Needs Attention widget). */
export type SmbNeedsAttentionItem = {
  id: string;
  name: string;
  subtitle: string;
  href: string;
};

export type SmbWorkforceDay = {
  date: string;
  label: string;
  scheduled: number;
  clockedIn: number | null;
};

export type SmbGoalStatus = "on_track" | "at_risk" | "off_track" | "no_data";

export type SmbDashboardPayload = {
  greeting: string;
  userName: string;
  todayLabel: string;
  stats: {
    totalEmployees: SmbTrendMetric;
    onScheduleToday: { value: number; attendanceRatePct: number | null };
    pendingTimeOff: { value: number };
    openTasks: SmbTrendMetric;
    /** FSD H2 default KPI set (BUG-534): Active Workers, New Candidates, Newly Onboarded, Hired. */
    newCandidates: SmbTrendMetric;
    newlyOnboarded: SmbTrendMetric;
    hired: { value: number };
  };
  workforce: SmbWorkforceDay[];
  snapshot: {
    productivityChangePct: number | null;
    hoursThisPeriod: number;
    hoursLastPeriod: number;
    goalStatus: SmbGoalStatus;
    weekAttendancePct: number | null;
    quarterLabel: string;
  };
  recentActivity: SmbActivityItem[];
  upcomingEvents: SmbEventItem[];
  /** FSD H4: open jobs grouped by department and location (replaces Staffing's Jobs by Client). */
  openJobs: SmbOpenJobsGroup[];
  /** FSD H3: people waiting on onboarding, longest-waiting first. */
  needsAttention: SmbNeedsAttentionItem[];
  /** Live counts for Needs attention widget quick-links. */
  needsSummary?: DashboardNeedsSummary;
};

type AttendanceRow = {
  id: string;
  worker_id: string;
  attendance_date: string;
  status: string;
  clock_in_at: string;
  clock_out_at: string | null;
  total_seconds: number | null;
};

type ScheduleShiftRow = { worker_id: string; work_date: string };

type RequestRow = {
  id: string;
  worker_id: string;
  request_type: string;
  off_type: string | null;
  status: string;
  start_date: string;
  end_date: string;
  created_at: string;
};

type NameRow = { id: string; first_name: string | null; last_name: string | null };

const WEEK_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const ONBOARDING_STATUSES = ["approved", "pending", "Approved", "Pending"];
const ROW_LIMIT = 5000;
const FEED_LIMIT = 5;

export function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return current > 0 ? 100 : null;
  return Math.round(((current - previous) / previous) * 100);
}

export function greetingForHour(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export function quarterLabel(isoDate: string): string {
  const [year, month] = isoDate.split("-").map(Number);
  return `Q${Math.floor((month - 1) / 3) + 1} ${year}`;
}

export function agoLabel(iso: string | null, now: Date = new Date()): string {
  if (!iso) return "—";
  const ms = now.getTime() - new Date(iso).getTime();
  if (Number.isNaN(ms)) return "—";
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/** Monday-first ISO dates of the Eastern week containing `now`. */
export function currentWeekDates(now: Date): string[] {
  const mondayOffset = (easternWeekdayIndex(now) + 6) % 7;
  return WEEK_LABELS.map((_, index) => easternDateString(addEasternDays(now, index - mondayOffset)));
}

function distinctWorkersByDate<T extends { worker_id: string }>(
  rows: T[],
  dateOf: (row: T) => string
): Map<string, number> {
  const sets = new Map<string, Set<string>>();
  for (const row of rows) {
    const key = dateOf(row);
    const set = sets.get(key) ?? new Set<string>();
    set.add(row.worker_id);
    sets.set(key, set);
  }
  return new Map(Array.from(sets, ([key, set]) => [key, set.size]));
}

export function buildWorkforceWeek(
  weekDates: string[],
  todayKey: string,
  shifts: ScheduleShiftRow[],
  attendance: Pick<AttendanceRow, "worker_id" | "attendance_date">[]
): SmbWorkforceDay[] {
  const scheduled = distinctWorkersByDate(shifts, (row) => row.work_date);
  const clocked = distinctWorkersByDate(attendance, (row) => row.attendance_date);
  return weekDates.map((date, index) => ({
    date,
    label: WEEK_LABELS[index],
    scheduled: scheduled.get(date) ?? 0,
    clockedIn: date > todayKey ? null : clocked.get(date) ?? 0,
  }));
}

/** Share of scheduled worker-days this week (through today) that had a clock-in. */
export function weekAttendancePct(days: SmbWorkforceDay[]): number | null {
  let scheduled = 0;
  let attended = 0;
  for (const day of days) {
    if (day.clockedIn === null) continue;
    scheduled += day.scheduled;
    attended += Math.min(day.scheduled, day.clockedIn);
  }
  return scheduled === 0 ? null : Math.round((attended / scheduled) * 100);
}

export function goalStatusFor(attendancePct: number | null): SmbGoalStatus {
  if (attendancePct === null) return "no_data";
  if (attendancePct >= 90) return "on_track";
  if (attendancePct >= 75) return "at_risk";
  return "off_track";
}

export function attendanceSeconds(row: AttendanceRow, now: Date): number {
  if (typeof row.total_seconds === "number") return Math.max(0, row.total_seconds);
  const start = new Date(row.clock_in_at).getTime();
  const end = row.clock_out_at ? new Date(row.clock_out_at).getTime() : now.getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.max(0, Math.round((end - start) / 1000));
}

export function countInWindow(rows: { created_at: string | null }[], fromIso: string, toIso: string): number {
  return rows.filter((row) => row.created_at && row.created_at >= fromIso && row.created_at <= toIso).length;
}

function dateLabel(isoDate: string, todayKey: string): string {
  if (isoDate === todayKey) return "Today";
  return formatEastern(isoDate, { month: "short", day: "numeric", year: "numeric" }, isoDate);
}

function nameOf(map: Map<string, NameRow>, id: string | null | undefined, fallback: string): string {
  const row = id ? map.get(id) : undefined;
  if (!row) return fallback;
  return applicantDisplayName(row.first_name, row.last_name) || fallback;
}

const REQUEST_TYPE_LABEL: Record<string, string> = {
  time_off: "time off",
  schedule_change: "a schedule change",
  time_adjustment: "a time adjustment",
  other: "a request",
};

function formatClock(iso: string): string {
  return formatEastern(iso, { hour: "numeric", minute: "2-digit" }, "");
}

function formatTimeOfDay(time: string | null): string {
  const match = /^(\d{1,2}):(\d{2})/.exec((time ?? "").trim());
  if (!match) return "";
  const hour = Number(match[1]);
  return `${hour % 12 || 12}:${match[2]} ${hour >= 12 ? "PM" : "AM"}`;
}

/**
 * Same rows as the Workers page: this tenant, not archived, directory role worker.
 * Applicants in the hiring pipeline are not included.
 */
async function countVisibleDirectoryWorkers(
  supabase: SupabaseClient,
  tenantId: string
): Promise<number> {
  const run = (withRole: boolean) => {
    let query = supabase
      .from("workers")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .is("archived_at", null);
    if (withRole) query = query.eq("directory_role", "worker");
    return query;
  };

  let res = await run(true);
  if (res.error && /directory_role/i.test(res.error.message)) res = await run(false);
  if (res.error) {
    console.warn("[smb-dashboard] workers count", res.error.message);
    return 0;
  }
  return res.count ?? 0;
}

/** Throw on query errors for core data; log and fall back to empty for optional feeds. */
function rowsOrEmpty<T>(label: string, res: { data: unknown; error: { message: string } | null }): T[] {
  if (res.error) {
    console.warn(`[smb-dashboard] ${label}`, res.error.message);
    return [];
  }
  return (res.data ?? []) as T[];
}

/** Needs Attention: people in onboarding, longest-waiting first (FSD H3). */
export function buildNeedsAttention(
  rows: ReadonlyArray<NameRow & { created_at: string | null }>,
  now: Date = new Date()
): SmbNeedsAttentionItem[] {
  return [...rows]
    .sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")))
    .slice(0, FEED_LIMIT)
    .map((row) => ({
      id: row.id,
      name: applicantDisplayName(row.first_name, row.last_name),
      subtitle: row.created_at ? `Started onboarding ${agoLabel(row.created_at, now).toLowerCase()}` : "Onboarding",
      href: `/admin_recruiter/new/profile/${encodeURIComponent(row.id)}`,
    }));
}

export async function buildSmbDashboardPayload(
  supabase: SupabaseClient,
  tenantId: string,
  userId: string,
  now: Date = new Date(),
  role = "admin",
  godAdmin = false,
): Promise<SmbDashboardPayload> {
  const todayKey = easternDateString(now);
  const weekDates = currentWeekDates(now);
  const currentWindowStart = addEasternDays(now, -6);
  const previousWindowStart = addEasternDays(now, -13);
  const previousWindowEnd = new Date(currentWindowStart.getTime() - 1);
  const currentStartKey = easternDateString(currentWindowStart);
  const previousStartKey = easternDateString(previousWindowStart);
  const attendanceFrom = previousStartKey < weekDates[0] ? previousStartKey : weekDates[0];
  const nowIso = now.toISOString();
  const currentStartIso = currentWindowStart.toISOString();
  const previousStartIso = previousWindowStart.toISOString();
  const previousEndIso = previousWindowEnd.toISOString();

  const [
    profileRes,
    directoryWorkerCount,
    convertedThisWeekRes,
    weekShiftsRes,
    attendanceRes,
    pendingTimeOffRes,
    pendingRequestsRes,
    onboardingRes,
    recentHiresRes,
    recentHolidaysRes,
    recentShiftsRes,
    recentRequestsRes,
    upcomingHolidaysRes,
    upcomingInterviewsRes,
    upcomingTimeOffRes,
    openJobsRes,
    newCandidatesCurrent,
    newCandidatesPrevious,
    convertedPreviousWeekRes,
    workerStatusMetrics,
    needsSummary,
  ] = await Promise.all([
    supabase.from("users").select("first_name, last_name").eq("id", userId).maybeSingle(),
    countVisibleDirectoryWorkers(supabase, tenantId),
    supabase
      .from("workers")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .is("archived_at", null)
      .gte("converted_at", currentStartIso),
    supabase
      .from("employee_schedule_shifts")
      .select("worker_id, work_date")
      .eq("tenant_id", tenantId)
      .gte("work_date", weekDates[0])
      .lte("work_date", weekDates[6])
      .limit(ROW_LIMIT),
    supabase
      .from("applicant_attendance_logs")
      .select("id, worker_id, attendance_date, status, clock_in_at, clock_out_at, total_seconds")
      .eq("tenant_id", tenantId)
      .gte("attendance_date", attendanceFrom)
      .order("clock_in_at", { ascending: false })
      .limit(ROW_LIMIT),
    supabase
      .from("worker_requests")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .eq("status", "pending")
      .eq("request_type", "time_off"),
    supabase
      .from("worker_requests")
      .select("id, created_at", { count: "exact" })
      .eq("tenant_id", tenantId)
      .eq("status", "pending")
      .neq("request_type", "time_off")
      .order("created_at", { ascending: false })
      .limit(500),
    supabase
      .from("worker")
      .select("id, first_name, last_name, created_at", { count: "exact" })
      .eq("tenant_id", tenantId)
      .in("status", ONBOARDING_STATUSES)
      .order("created_at", { ascending: false })
      .limit(500),
    supabase
      .from("workers")
      .select("id, candidate_id, first_name, last_name, converted_at")
      .eq("tenant_id", tenantId)
      .is("archived_at", null)
      .order("converted_at", { ascending: false })
      .limit(FEED_LIMIT),
    supabase
      .from("tenant_holidays")
      .select("id, name, holiday_date, created_at")
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(FEED_LIMIT),
    supabase
      .from("employee_schedule_shifts")
      .select("id, worker_id, title, work_date, created_at")
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(FEED_LIMIT),
    supabase
      .from("worker_requests")
      .select("id, worker_id, request_type, off_type, status, start_date, end_date, created_at")
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(FEED_LIMIT),
    supabase
      .from("tenant_holidays")
      .select("id, name, holiday_date, is_paid")
      .eq("tenant_id", tenantId)
      .gte("holiday_date", todayKey)
      .order("holiday_date", { ascending: true })
      .limit(FEED_LIMIT),
    supabase
      .from("interview_schedules")
      .select("id, worker_id, title, scheduled_date, start_time, end_time")
      .eq("tenant_id", tenantId)
      .gte("scheduled_date", todayKey)
      .neq("status", "cancelled")
      .order("scheduled_date", { ascending: true })
      .order("start_time", { ascending: true })
      .limit(FEED_LIMIT),
    supabase
      .from("worker_requests")
      .select("id, worker_id, request_type, off_type, status, start_date, end_date, created_at")
      .eq("tenant_id", tenantId)
      .eq("status", "approved")
      .eq("request_type", "time_off")
      .gte("start_date", todayKey)
      .order("start_date", { ascending: true })
      .limit(FEED_LIMIT),
    supabase
      .from("job_requisitions")
      .select("department, facility_name, location")
      .eq("tenant_id", tenantId)
      .in("status", [...PUBLIC_ACCEPTING_JOB_STATUS_QUERY])
      .limit(ROW_LIMIT),
    // Applicants list excludes converted workers; count the same open candidate set.
    countSmbNewCandidatesCreatedBetween(supabase, tenantId, currentStartIso, nowIso).catch(() => 0),
    countSmbNewCandidatesCreatedBetween(supabase, tenantId, previousStartIso, previousEndIso).catch(() => 0),
    supabase
      .from("workers")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .is("archived_at", null)
      .gte("converted_at", previousStartIso)
      .lte("converted_at", previousEndIso),
    fetchWorkerStatusMetrics(supabase, tenantId).catch(() => emptyWorkerStatusMetrics),
    loadDashboardNeedsSummary(supabase, tenantId, userId, role, godAdmin).catch(() => undefined),
  ]);

  if (profileRes.error) throw profileRes.error;

  const weekShifts = rowsOrEmpty<ScheduleShiftRow>("employee_schedule_shifts", weekShiftsRes);
  const attendance = rowsOrEmpty<AttendanceRow>("applicant_attendance_logs", attendanceRes);
  const pendingRequests = rowsOrEmpty<{ id: string; created_at: string }>("worker_requests:pending", pendingRequestsRes);
  const onboarding = rowsOrEmpty<NameRow & { created_at: string }>("worker:onboarding", onboardingRes);
  const recentHires = rowsOrEmpty<NameRow & { candidate_id: string; converted_at: string }>("workers", recentHiresRes);
  const recentHolidays = rowsOrEmpty<{ id: string; name: string; holiday_date: string; created_at: string }>(
    "tenant_holidays:recent",
    recentHolidaysRes
  );
  const recentShifts = rowsOrEmpty<{ id: string; worker_id: string; title: string; work_date: string; created_at: string }>(
    "employee_schedule_shifts:recent",
    recentShiftsRes
  );
  const recentRequests = rowsOrEmpty<RequestRow>("worker_requests:recent", recentRequestsRes);
  const upcomingHolidays = rowsOrEmpty<{ id: string; name: string; holiday_date: string; is_paid: boolean }>(
    "tenant_holidays:upcoming",
    upcomingHolidaysRes
  );
  const upcomingInterviews = rowsOrEmpty<{
    id: string;
    worker_id: string | null;
    title: string | null;
    scheduled_date: string;
    start_time: string;
    end_time: string | null;
  }>("interview_schedules", upcomingInterviewsRes);
  const upcomingTimeOff = rowsOrEmpty<RequestRow>("worker_requests:upcoming", upcomingTimeOffRes);

  // Names: attendance, requests and interviews point at public.worker; schedule shifts at public.workers.
  const candidateIds = new Set<string>();
  for (const row of attendance.slice(0, FEED_LIMIT)) candidateIds.add(row.worker_id);
  for (const row of [...recentRequests, ...upcomingTimeOff]) candidateIds.add(row.worker_id);
  for (const row of upcomingInterviews) if (row.worker_id) candidateIds.add(row.worker_id);
  const employeeIds = new Set(recentShifts.map((row) => row.worker_id));

  const [candidateNamesRes, employeeNamesRes] = await Promise.all([
    candidateIds.size
      ? supabase
          .from("worker")
          .select("id, first_name, last_name")
          .eq("tenant_id", tenantId)
          .in("id", Array.from(candidateIds))
      : Promise.resolve({ data: [], error: null }),
    employeeIds.size
      ? supabase
          .from("workers")
          .select("id, first_name, last_name")
          .eq("tenant_id", tenantId)
          .in("id", Array.from(employeeIds))
      : Promise.resolve({ data: [], error: null }),
  ]);
  const candidateNames = new Map(
    rowsOrEmpty<NameRow>("worker:names", candidateNamesRes).map((row) => [row.id, row])
  );
  const employeeNames = new Map(
    rowsOrEmpty<NameRow>("workers:names", employeeNamesRes).map((row) => [row.id, row])
  );

  // Total Workers matches the Workers list. Do not fall back to pipeline applicants.
  const totalEmployees = directoryWorkerCount;
  const joinedThisWeek = convertedThisWeekRes.error ? 0 : convertedThisWeekRes.count ?? 0;

  const workforce = buildWorkforceWeek(weekDates, todayKey, weekShifts, attendance);
  const today = workforce.find((day) => day.date === todayKey);
  const scheduledToday = today?.scheduled ?? 0;
  const clockedInToday = today?.clockedIn ?? 0;

  const openTaskRows = [...pendingRequests, ...onboarding];
  const openTasksCount =
    (pendingRequestsRes.error ? 0 : pendingRequestsRes.count ?? pendingRequests.length) +
    (onboardingRes.error ? 0 : onboardingRes.count ?? onboarding.length);

  // Snapshot: tracked hours over the last 7 days vs the 7 before.
  let currentSeconds = 0;
  let previousSeconds = 0;
  for (const row of attendance) {
    if (row.attendance_date >= currentStartKey && row.attendance_date <= todayKey) {
      currentSeconds += attendanceSeconds(row, now);
    } else if (row.attendance_date >= previousStartKey && row.attendance_date < currentStartKey) {
      previousSeconds += attendanceSeconds(row, now);
    }
  }
  const attendancePct = weekAttendancePct(workforce);

  // Recent activity
  const activity: SmbActivityItem[] = [
    ...attendance.slice(0, FEED_LIMIT).map((row): SmbActivityItem => {
      const name = nameOf(candidateNames, row.worker_id, "A worker");
      const clockedOut = row.status === "clocked_out" && row.clock_out_at;
      const at = clockedOut ? (row.clock_out_at as string) : row.clock_in_at;
      return {
        id: `attendance-${row.id}`,
        kind: "attendance",
        title: `${name} clocked ${clockedOut ? "out" : "in"}`,
        subtitle: formatClock(at) ? `at ${formatClock(at)}` : name,
        agoLabel: agoLabel(at, now),
        href: "/admin_recruiter/attendance",
        at,
      };
    }),
    ...recentHires
      .filter((row) => row.converted_at)
      .map((row): SmbActivityItem => {
        const name = applicantDisplayName(row.first_name, row.last_name) || "A new worker";
        return {
          id: `hire-${row.id}`,
          kind: "recruitment",
          title: `${name} was hired`,
          subtitle: "Added to your team",
          agoLabel: agoLabel(row.converted_at, now),
          href: `/admin_recruiter/workers/${row.candidate_id}/profile`,
          at: row.converted_at,
        };
      }),
    ...recentHolidays.map((row): SmbActivityItem => ({
      id: `holiday-${row.id}`,
      kind: "announcement",
      title: `${row.name} holiday announced`,
      subtitle: dateLabel(row.holiday_date, todayKey),
      agoLabel: agoLabel(row.created_at, now),
      href: "/admin_recruiter/scheduling",
      at: row.created_at,
    })),
    ...recentShifts.map((row): SmbActivityItem => ({
      id: `shift-${row.id}`,
      kind: "schedule",
      title: `${row.title} scheduled`,
      subtitle: `${nameOf(employeeNames, row.worker_id, "Worker")} · ${dateLabel(row.work_date, todayKey)}`,
      agoLabel: agoLabel(row.created_at, now),
      href: "/admin_recruiter/calendar/shifts",
      at: row.created_at,
    })),
    ...recentRequests.map((row): SmbActivityItem => ({
      id: `request-${row.id}`,
      kind: "time_off",
      title: `${nameOf(candidateNames, row.worker_id, "A worker")} requested ${
        row.request_type === "time_off" && row.off_type ? row.off_type.toLowerCase() : REQUEST_TYPE_LABEL[row.request_type] ?? "a request"
      }`,
      subtitle: row.status === "pending" ? "Awaiting review" : `Request ${row.status}`,
      agoLabel: agoLabel(row.created_at, now),
      href: "/admin_recruiter/scheduling/requests",
      at: row.created_at,
    })),
  ]
    .filter((item) => item.at)
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .slice(0, FEED_LIMIT);

  // Upcoming events
  const events: (SmbEventItem & { sortKey: string })[] = [
    ...upcomingHolidays.map((row) => ({
      id: `holiday-${row.holiday_date}-${row.id}`,
      kind: "holiday" as const,
      title: row.name,
      subtitle: row.is_paid ? "Paid holiday · All day" : "Holiday · All day",
      date: row.holiday_date,
      dateLabel: dateLabel(row.holiday_date, todayKey),
      isToday: row.holiday_date === todayKey,
      href: "/admin_recruiter/scheduling",
      sortKey: `${row.holiday_date} 00:00`,
    })),
    ...upcomingInterviews.map((row) => {
      const name = nameOf(candidateNames, row.worker_id, "");
      const start = formatTimeOfDay(row.start_time);
      const end = formatTimeOfDay(row.end_time);
      return {
        id: `interview-${row.id}`,
        kind: "interview" as const,
        title: row.title?.trim() || (name ? `Interview with ${name}` : "Interview"),
        subtitle: [start && end ? `${start} - ${end}` : start, name].filter(Boolean).join(" · ") || "Interview",
        date: row.scheduled_date,
        dateLabel: dateLabel(row.scheduled_date, todayKey),
        isToday: row.scheduled_date === todayKey,
        href: "/admin_recruiter/calendar",
        sortKey: `${row.scheduled_date} ${row.start_time ?? ""}`,
      };
    }),
    ...upcomingTimeOff.map((row) => ({
      id: `time-off-${row.id}`,
      kind: "time_off" as const,
      title: `${nameOf(candidateNames, row.worker_id, "Worker")} · ${row.off_type ?? "Time off"}`,
      subtitle:
        row.end_date && row.end_date !== row.start_date
          ? `Until ${dateLabel(row.end_date, todayKey)}`
          : "All day",
      date: row.start_date,
      dateLabel: dateLabel(row.start_date, todayKey),
      isToday: row.start_date === todayKey,
      href: "/admin_recruiter/scheduling/who-is-off",
      sortKey: `${row.start_date} 00:01`,
    })),
  ];
  const upcomingEvents: SmbEventItem[] = events
    .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
    .slice(0, FEED_LIMIT)
    .map((event) => {
      const { sortKey, ...rest } = event;
      void sortKey;
      return rest;
    });

  const userName =
    [profileRes.data?.first_name, profileRes.data?.last_name].filter(Boolean).join(" ").trim() || "there";

  return {
    greeting: greetingForHour(easternHour(now)),
    userName,
    todayLabel: formatEastern(todayKey, { weekday: "long", month: "long", day: "numeric", year: "numeric" }),
    stats: {
      totalEmployees: {
        value: totalEmployees,
        changePct: pctChange(totalEmployees, Math.max(0, totalEmployees - joinedThisWeek)),
      },
      onScheduleToday: {
        value: scheduledToday,
        attendanceRatePct:
          scheduledToday > 0 ? Math.min(100, Math.round((clockedInToday / scheduledToday) * 100)) : null,
      },
      pendingTimeOff: { value: pendingTimeOffRes.error ? 0 : pendingTimeOffRes.count ?? 0 },
      openTasks: {
        value: openTasksCount,
        changePct: pctChange(
          countInWindow(openTaskRows, currentStartIso, nowIso),
          countInWindow(openTaskRows, previousStartIso, previousEndIso)
        ),
      },
      newCandidates: {
        value: newCandidatesCurrent,
        changePct: pctChange(newCandidatesCurrent, newCandidatesPrevious),
      },
      newlyOnboarded: {
        value: joinedThisWeek,
        changePct: pctChange(
          joinedThisWeek,
          convertedPreviousWeekRes.error ? 0 : convertedPreviousWeekRes.count ?? 0
        ),
      },
      hired: { value: workerStatusMetrics.hires },
    },
    workforce,
    snapshot: {
      productivityChangePct: pctChange(currentSeconds, previousSeconds),
      hoursThisPeriod: Math.round(currentSeconds / 360) / 10,
      hoursLastPeriod: Math.round(previousSeconds / 360) / 10,
      goalStatus: goalStatusFor(attendancePct),
      weekAttendancePct: attendancePct,
      quarterLabel: quarterLabel(todayKey),
    },
    recentActivity: activity,
    upcomingEvents,
    needsAttention: buildNeedsAttention(onboarding, now),
    needsSummary,
    openJobs: groupOpenJobsByDepartmentLocation(
      rowsOrEmpty<{ department: string | null; facility_name: string | null; location: string | null }>(
        "job_requisitions:open",
        openJobsRes
      )
    ),
  };
}
