"use client";

import Link from "next/link";
import { type ReactNode } from "react";
import { applicationPath } from "@/lib/tenant/with-tenant";
import type { WorkerMonthSchedulePayload } from "@/lib/applicant-portal/load-worker-month-schedule";
import { useWorkerPeriods } from "./WorkerTimeViews";
import { useWorkerNotifications } from "./WorkerNotifications";
import {
  getCurrentWeekBounds,
  formatDecimalHours,
  scheduledWork,
  weeklyEarnings,
} from "./worker-dashboard-utils";
import { easternDateString } from "@/lib/datetime/eastern";
import { CalendarDays, ChevronDown, ChevronRight, Clock, FileText, Megaphone, Palmtree } from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import AnalyticsChartFrame from "@/app/components/charts/AnalyticsChartFrame";
import type { ApplicantNote, Appointment, AppointmentSlot, AttendanceLog } from "./types";
import {
  buildWeeklyScheduleRows,
  getAttendanceDaySummary,
  scheduledAttendanceDates,
  getAttendanceMonthOptions,
  getGreeting,
  getPtoBalancePlaceholders,
  mapNotesToAnnouncements,
} from "./worker-dashboard-utils";
import { WORKER_PORTAL_PAGE_PAD_CLASS } from "./worker-schedule-typography";

const SCHEDULE_HREF = "/application/applicant-dashboard/schedule?view=calendar";
const NOTES_HREF = "/application/applicant-dashboard/notifications?filter=announcements";
const TIME_TRACKING_HREF = "/application/applicant-dashboard/schedule";
const TIME_OFF_HREF = SCHEDULE_HREF + "&section=timeoff";
const DOCUMENTS_HREF = "/application/applicant-dashboard/documents";

const CARD_CLASS = "w-full min-w-0 rounded-xl border border-[#E5E7EB] bg-white";
const VIEW_ALL_CLASS =
  "font-[Inter,sans-serif] text-[14px] font-medium leading-5 text-[color:var(--brand-primary)] hover:underline";

const SCHEDULE_DATE_TONES = [
  { bg: "#DBEAFE", text: "#1D4ED8" },
  { bg: "#FFEDD5", text: "#C2410C" },
  { bg: "#FEE2E2", text: "#B91C1C" },
  { bg: "#FEF9C3", text: "#A16207" },
  { bg: "#DCFCE7", text: "#15803D" },
] as const;

const QUICK_ACTIONS = [
  {
    id: "schedule",
    label: "View Schedule",
    subtitle: "See your upcoming shifts",
    href: SCHEDULE_HREF,
    Icon: CalendarDays,
    iconBg: "#DBEAFE",
    iconColor: "#2563EB",
  },
  {
    id: "clock",
    label: "Clock In / Out",
    subtitle: "Manage your attendance",
    href: TIME_TRACKING_HREF,
    Icon: Clock,
    iconBg: "#DCFCE7",
    iconColor: "#16A34A",
  },
  {
    id: "pto",
    label: "Request PTO",
    subtitle: "Apply for time off",
    href: TIME_OFF_HREF + "&request=1",
    Icon: Palmtree,
    iconBg: "#EDE9FE",
    iconColor: "#7C3AED",
  },
  {
    id: "documents",
    label: "My Documents",
    subtitle: "View your files",
    href: DOCUMENTS_HREF,
    Icon: FileText,
    iconBg: "#FFEDD5",
    iconColor: "#EA580C",
  },
] as const;

function WorkerCardShell({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={`${CARD_CLASS} flex h-full flex-col`}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] px-4 py-3.5 sm:px-5">
        <h2 className="min-w-0 font-[Inter,sans-serif] text-[16px] font-semibold leading-6 text-[#111827]">
          {title}
        </h2>
        {action}
      </div>
      <div className="flex flex-1 flex-col p-4 sm:p-5">{children}</div>
    </section>
  );
}

function ScheduleStatusBadge({ hasShift }: { hasShift: boolean }) {
  if (!hasShift) {
    return (
      <span className="inline-flex rounded-full bg-[#F3F4F6] px-3 py-1 text-[12px] font-semibold text-[#6B7280]">
        No Shift
      </span>
    );
  }

  return (
    <span className="inline-flex rounded-full bg-[#D1FAE5] px-3 py-1 text-[12px] font-semibold text-[#047857]">
      Scheduled
    </span>
  );
}

function AttendanceDonut({ pct }: { pct: number }) {
  const safePct = Math.min(100, Math.max(0, pct));
  const isEmpty = safePct === 0;
  const data = isEmpty
    ? [{ key: "empty", value: 1 }]
    : [
        { key: "progress", value: safePct },
        { key: "remaining", value: Math.max(0, 100 - safePct) },
      ];

  return (
    <div className="flex flex-col items-center">
      <AnalyticsChartFrame className="relative flex h-[140px] w-[140px] shrink-0 items-center justify-center sm:h-[160px] sm:w-[160px]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
            <Pie
              data={data}
              dataKey="value"
              cx="50%"
              cy="50%"
              innerRadius="58%"
              outerRadius="82%"
              startAngle={90}
              endAngle={-270}
              stroke="#FFFFFF"
              strokeWidth={2}
            >
              {isEmpty ? (
                <Cell fill="#E5E7EB" />
              ) : (
                <>
                  <Cell fill="var(--brand-primary)" />
                  <Cell fill="#E5E7EB" />
                </>
              )}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="font-[Inter,sans-serif] text-[28px] font-semibold leading-8 text-[#111827]">
            {safePct}%
          </span>
        </div>
      </AnalyticsChartFrame>
      <p className="mt-2 font-[Inter,sans-serif] text-[13px] font-medium leading-4 text-[#6B7280]">
        Attendance Rate
      </p>
    </div>
  );
}

type WorkerDashboardOverviewProps = {
  userName: string;
  appointment: Appointment | null;
  selectedSlot: AppointmentSlot | null;
  recentAttendance: AttendanceLog[];
  notes: ApplicantNote[];
  notesLoading: boolean;
  attendanceMonth: string;
  setAttendanceMonth: (value: string) => void;
  calendar?: WorkerMonthSchedulePayload;
  weekSchedule?: WorkerMonthSchedulePayload;
  weekLogs?: AttendanceLog[];
  active?: AttendanceLog | null;
  loadingWeek: boolean;
  loadingAttendance: boolean;
  attendanceReady: boolean;
  credentialNotice: string | null;
};

export function WorkerDashboardOverview({
  userName,
  appointment,
  selectedSlot,
  recentAttendance,
  notes,
  notesLoading,
  attendanceMonth,
  setAttendanceMonth,
  calendar,
  weekSchedule,
  weekLogs,
  active,
  loadingWeek,
  loadingAttendance,
  attendanceReady,
  credentialNotice,
}: WorkerDashboardOverviewProps) {
  const monthOptions = getAttendanceMonthOptions();
  const { notifications } = useWorkerNotifications();
  const periods = useWorkerPeriods();
  const sheets = periods.data?.timesheets ?? [];
  const returned = sheets.find((sheet) => sheet.status === "rejected");
  const due = sheets.find(
    (sheet) =>
      sheet.status === "draft" && sheet.period_end < easternDateString(new Date()) && sheet.entries?.length,
  );
  const reminder = returned
    ? { title: "Timesheet sent back · " + returned.period_start + " – " + returned.period_end }
    : due
      ? { title: "Timesheet due · " + due.period_start + " – " + due.period_end }
      : notifications.find(
          (item) => !item.is_read && /timesheet/i.test((item.type ?? "") + " " + (item.title ?? "")),
        );
  const work = scheduledWork(weekSchedule);
  const { start, end } = getCurrentWeekBounds();
  const week = work.filter(
    (s) => s.workDate >= easternDateString(start) && s.workDate <= easternDateString(end),
  );
  const summary = weeklyEarnings(weekLogs ?? [], week);
  const scheduleRows = buildWeeklyScheduleRows(appointment, selectedSlot, work);
  const announcements = mapNotesToAnnouncements(notes);
  const scheduledDates = new Set(scheduledWork(calendar).map((shift) => shift.workDate));
  if (!calendar)
    for (const date of scheduledAttendanceDates(appointment, selectedSlot)) scheduledDates.add(date);
  const attendanceSummary = getAttendanceDaySummary(
    recentAttendance,
    new Date(),
    attendanceMonth || undefined,
    scheduledDates,
    scheduledWork(calendar),
  );
  const ptoItems = getPtoBalancePlaceholders();
  const timeOff = weekSchedule?.timeOff ?? [];
  const upcomingLeave = timeOff
    .filter((item) => item.status === "approved" && item.endDate >= easternDateString(new Date()))
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
  const displayName = userName.trim() || "there";

  return (
    <div className={`${WORKER_PORTAL_PAGE_PAD_CLASS} space-y-4`}>
      <header>
        <h1 className="font-[Inter,sans-serif] text-[20px] font-semibold leading-7 text-[#111827] max-[319px]:text-[18px] sm:text-[28px] sm:leading-9">
          {getGreeting()}, {displayName}!
        </h1>
        <p className="mt-1 font-[Inter,sans-serif] text-[14px] font-normal leading-5 text-[#6B7280] sm:text-[16px] sm:leading-6">
          Here&apos;s what&apos;s happening with your work today.
        </p>
      </header>

      {reminder && (
        <Link
          href={applicationPath(TIME_TRACKING_HREF + "?tab=timesheets")}
          className="block rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-900"
        >
          {reminder.title || "Review your timesheet"} · View timesheets →
        </Link>
      )}
      {credentialNotice && (
        <Link
          href={applicationPath("/application/applicant-dashboard/licenses")}
          className="block rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-900"
        >
          {credentialNotice} · Review credentials →
        </Link>
      )}
      <div className="grid w-full min-w-0 grid-cols-1 gap-3 min-[480px]:grid-cols-2 xl:grid-cols-4">
        {QUICK_ACTIONS.map((action) => (
          <Link
            key={action.id}
            href={applicationPath(action.href)}
            className={`${CARD_CLASS} flex min-h-[84px] items-center gap-3 px-4 py-3.5 transition hover:bg-[#F9FAFB]`}
          >
            <span
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: action.iconBg, color: action.iconColor }}
              aria-hidden
            >
              <action.Icon className="h-5 w-5" strokeWidth={1.75} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-[Inter,sans-serif] text-[14px] font-semibold leading-5 text-[#111827]">
                {action.id === "clock" && active
                  ? active.break_started_at
                    ? "On break"
                    : "On the clock"
                  : action.label}
              </span>
              <span className="mt-0.5 block font-[Inter,sans-serif] text-[12px] leading-4 text-[#6B7280]">
                {action.subtitle}
              </span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#9CA3AF]" aria-hidden />
          </Link>
        ))}
      </div>

      <div className="grid w-full min-w-0 items-stretch gap-3.5 lg:grid-cols-2">
        <WorkerCardShell
          title="Upcoming Schedule"
          action={
            <Link href={applicationPath(SCHEDULE_HREF)} className={VIEW_ALL_CLASS}>
              View All
            </Link>
          }
        >
          {loadingWeek ? (
            <p role="status">Loading schedule…</p>
          ) : !weekSchedule && !appointment ? (
            <p className="text-sm text-slate-500">Schedule unavailable.</p>
          ) : (
            <ul className="flex flex-1 flex-col gap-2.5">
              {scheduleRows.map((row, index) => {
                const tone = SCHEDULE_DATE_TONES[index % SCHEDULE_DATE_TONES.length];
                const hasShift = row.status !== "none";
                return (
                  <li key={row.id} className="flex min-w-0 flex-wrap items-center gap-2">
                    <div
                      className="flex h-[54px] w-[54px] shrink-0 flex-col items-center justify-center rounded-xl"
                      style={{ backgroundColor: tone.bg, color: tone.text }}
                    >
                      <span className="font-[Inter,sans-serif] text-[11px] leading-3">
                        {row.weekdayLabel}
                      </span>
                      <span className="mt-0.5 font-[Inter,sans-serif] text-[12px] font-semibold leading-4">
                        {row.dateLabel.replace(/^([A-Za-z]+)\s/, "$1 ")}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1 basis-24">
                      <p className="break-words font-[Inter,sans-serif] text-[14px] font-semibold leading-5 text-[#111827]">
                        {hasShift ? row.timeRange : "No shift scheduled"}
                      </p>
                      <p className="mt-0.5 break-words font-[Inter,sans-serif] text-[12px] leading-4 text-[#6B7280]">
                        {hasShift ? row.location : "—"}
                      </p>
                    </div>
                    <div className="shrink-0">
                      <ScheduleStatusBadge hasShift={hasShift} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </WorkerCardShell>

        <WorkerCardShell
          title="Attendance Summary"
          action={
            <label className="relative inline-flex items-center">
              <span className="sr-only">Attendance month</span>
              <select
                value={attendanceMonth}
                onChange={(event) => setAttendanceMonth(event.target.value)}
                className="appearance-none rounded-lg border border-[#E5E7EB] bg-white py-1.5 pl-3 pr-8 font-[Inter,sans-serif] text-[13px] font-medium text-[#374151] outline-none focus:border-[#93C5FD]"
              >
                {monthOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-[#6B7280]"
                aria-hidden
              />
            </label>
          }
        >
          {loadingAttendance || !attendanceReady || !attendanceSummary.expectedDays ? (
            <p className="my-auto py-8 text-center text-sm text-slate-500">
              {loadingAttendance
                ? "Loading attendance…"
                : !attendanceReady
                  ? "Attendance unavailable."
                  : "No scheduled days in this period."}
            </p>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-6 sm:flex-row sm:justify-between">
              <Link
                className="hover:underline"
                href={applicationPath(TIME_TRACKING_HREF + "?tab=attendance")}
                aria-label="View attendance history"
              >
                <AttendanceDonut pct={attendanceSummary.pct} />
              </Link>
              <dl className="grid w-full min-w-0 grid-cols-1 gap-4 sm:max-w-[200px]">
                <div>
                  <dd className="font-[Inter,sans-serif] text-[22px] font-semibold leading-7 text-[#111827]">
                    {attendanceSummary.daysPresent} / {attendanceSummary.expectedDays || "—"}
                  </dd>
                  <dt className="mt-1 font-[Inter,sans-serif] text-[13px] leading-4 text-[#6B7280]">
                    Days Present
                  </dt>
                </div>
                <div>
                  <dd className="font-[Inter,sans-serif] text-[22px] font-semibold leading-7 text-[#111827]">
                    {attendanceSummary.daysLate}
                  </dd>
                  <dt className="mt-1 font-[Inter,sans-serif] text-[13px] leading-4 text-[#6B7280]">Late</dt>
                </div>
                <div>
                  <dd className="font-[Inter,sans-serif] text-[22px] font-semibold leading-7 text-[#111827]">
                    {attendanceSummary.daysAbsent}
                  </dd>
                  <dt className="mt-1 font-[Inter,sans-serif] text-[13px] leading-4 text-[#6B7280]">
                    Absent
                  </dt>
                </div>
              </dl>
            </div>
          )}
        </WorkerCardShell>
      </div>

      <div className="grid w-full min-w-0 items-stretch gap-3.5 lg:grid-cols-2">
        <WorkerCardShell
          title="Hours This Week"
          action={
            <Link className={VIEW_ALL_CLASS} href={applicationPath(TIME_TRACKING_HREF + "?tab=timesheets")}>
              Timesheets
            </Link>
          }
        >
          <p className="text-2xl font-semibold text-slate-900">
            {loadingWeek ? "Loading…" : weekLogs ? formatDecimalHours(summary.hours) + " h" : "Unavailable"}
          </p>
          <p className="mt-2 text-sm text-slate-500">
            {weekSchedule
              ? week.length + " scheduled shift" + (week.length === 1 ? "" : "s")
              : "Schedule unavailable"}{" "}
            · Monday to Sunday
          </p>
        </WorkerCardShell>
        <WorkerCardShell title="Earnings estimate">
          <p className="text-2xl font-semibold text-[color:var(--brand-primary)]">
            {loadingWeek
              ? "Loading…"
              : !weekLogs || !weekSchedule || summary.amount === null
                ? "Unavailable"
                : summary.amount.toLocaleString("en-US", { style: "currency", currency: "USD" })}
          </p>
          <p className="mt-2 text-xs text-slate-500">
            {summary.amount === null ? "An hourly rate could not be matched to every shift. " : ""}Based on
            hours worked this week. Excludes overtime premiums, taxes and deductions.
          </p>
        </WorkerCardShell>
      </div>
      <div className="grid min-w-0 items-stretch gap-3.5 lg:grid-cols-2">
        <WorkerCardShell
          title="PTO Balance"
          action={
            <Link href={applicationPath(TIME_OFF_HREF)} className={VIEW_ALL_CLASS}>
              View All
            </Link>
          }
        >
          <div className="flex flex-1 flex-col justify-center gap-5">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[color:color-mix(in_srgb,var(--brand-primary)_10%,white)] text-[color:var(--brand-primary)]">
              <span className="relative" aria-hidden>
                <CalendarDays className="h-6 w-6" strokeWidth={1.75} />
                <Palmtree className="absolute -bottom-1 -right-1 h-3.5 w-3.5" strokeWidth={2} />
              </span>
            </div>
            <div className="grid grid-cols-3 gap-3">
              {ptoItems.map((item) => (
                <div key={item.id} className="min-w-0">
                  <p className="font-[Inter,sans-serif] text-[28px] font-semibold leading-8 text-[#111827]">
                    {item.valueLabel}
                  </p>
                  <p className="mt-1 font-[Inter,sans-serif] text-[13px] leading-4 text-[#6B7280]">
                    {item.label}
                  </p>
                </div>
              ))}
            </div>
            <p className="font-[Inter,sans-serif] text-[12px] leading-4 text-[#9CA3AF]">
              {upcomingLeave
                ? "Approved time off · " + upcomingLeave.startDate + " – " + upcomingLeave.endDate
                : "No balance information is available."}
            </p>
          </div>
        </WorkerCardShell>

        <WorkerCardShell
          title="Company Announcement"
          action={
            <Link href={applicationPath(NOTES_HREF)} className={VIEW_ALL_CLASS}>
              View All
            </Link>
          }
        >
          {notesLoading ? (
            <p role="status">Loading announcements…</p>
          ) : announcements.length === 0 ? (
            <p className="flex flex-1 items-center justify-center py-8 text-center text-sm text-[#6B7280]">
              No announcements yet.
            </p>
          ) : (
            <ul className="flex flex-1 flex-col gap-4">
              {announcements.map((item) => (
                <li key={item.id} className="flex gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[color:color-mix(in_srgb,var(--brand-primary)_10%,white)] text-[color:var(--brand-primary)]">
                    <Megaphone className="h-5 w-5" strokeWidth={1.75} aria-hidden />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="font-[Inter,sans-serif] text-[14px] font-semibold leading-5 text-[#111827]">
                        {item.title}
                      </p>
                      <span className="shrink-0 font-[Inter,sans-serif] text-[12px] leading-4 text-[#6B7280]">
                        {item.dateLabel}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 font-[Inter,sans-serif] text-[12px] leading-4 text-[#6B7280]">
                      {item.body}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </WorkerCardShell>
      </div>
    </div>
  );
}
