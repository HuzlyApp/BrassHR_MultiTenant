"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { ChevronDown, Link2, LoaderCircle, Pause, Play, Square } from "lucide-react";
import { WorkerBrandedIcon } from "./WorkerBrandedIcon";
import { WORKER_ICONS } from "./worker-icons";
import {
  formatDateOnly,
  formatDurationParts,
  formatScheduleDate,
  formatTimeParts,
  formatTimeRange,
  formatTimer,
  interviewStatusLabel,
  locationDisplay,
  meetingTypeLabel,
  scheduleStatusLabel,
} from "./format";
import type {
  Appointment,
  AppointmentSlot,
  AttendanceLog,
  WorkerInterview,
} from "./types";
import {
  WORKER_PORTAL_PAGE_PAD_CLASS,
  WORKER_SCHEDULE_CARD_CLASS,
  WORKER_SCHEDULE_SUBTITLE_CLASS,
  WORKER_SCHEDULE_SUBTITLE_STYLE,
  WORKER_SCHEDULE_TITLE_CLASS,
  WORKER_SCHEDULE_TITLE_STYLE,
  WORKER_SECTION_TITLE_CLASS,
  WORKER_SECTION_TITLE_STYLE,
  WORKER_SCHEDULE_ACTION_CONTROL_CLASS,
} from "./worker-schedule-typography";

import type { WorkerScheduleEvent } from "@/lib/applicant-portal/load-worker-month-schedule";
import { easternDateString as shiftDate } from "@/lib/datetime/eastern";

type Props = {
  shifts?: WorkerScheduleEvent[];
  shiftsFailed?: boolean;
  todayAttendance: AttendanceLog | null;
  activeAttendance: AttendanceLog | null;
  recentAttendance: AttendanceLog[];
  appointment: Appointment | null;
  selectedSlot: AppointmentSlot | null;
  availableSlots: AppointmentSlot[];
  interviews?: WorkerInterview[];
  selectedSlotId: string;
  rescheduleReason: string;
  showRescheduleReason: boolean;
  requestingSchedule: boolean;
  requestingReschedule: boolean;
  attendanceSubmitting: boolean;
  onSelectedSlotIdChange: (value: string) => void;
  onRescheduleReasonChange: (value: string) => void;
  onShowRescheduleReasonChange: (value: boolean) => void;
  onRequestSchedule: (event: FormEvent<HTMLFormElement>) => void;
  onRequestReschedule: (event: FormEvent<HTMLFormElement>) => void;
  onAttendanceAction: (action: "clock_in" | "clock_out" | "break_start" | "break_end") => void;
  scheduleView?: "calendar" | "attendance";
};

const EMPTY_SCHEDULE_MESSAGE = "There is nothing scheduled today.";

function SectionHeader({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <div className="border-b border-[#E5E7EB] px-4 py-3">
      <div className="flex items-center gap-2">
        <span className="flex h-[20px] w-[20px] shrink-0 items-center justify-center">{icon}</span>
        <span className={WORKER_SECTION_TITLE_CLASS} style={WORKER_SECTION_TITLE_STYLE}>
          {title}
        </span>
      </div>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex gap-2 text-[12px] leading-5">
      <span className="shrink-0 font-semibold text-[#374151]">{label}</span>
      <span className="min-w-0 text-[#374151]">{value}</span>
    </div>
  );
}

function TimeValue({ iso }: { iso: string | null | undefined }) {
  const { time, meridiem } = formatTimeParts(iso);
  if (time === "—") return <span className="text-[#94A3B8]">—</span>;
  return (
    <span className="inline-flex items-baseline gap-0.5">
      <span>{time}</span>
      {meridiem ? <span className="text-[#6B7280]">{meridiem}</span> : null}
    </span>
  );
}

function DurationValue({ seconds }: { seconds: number | null | undefined }) {
  const { hours, minutes } = formatDurationParts(seconds);
  if (seconds == null) return <span className="text-[#94A3B8]">—</span>;
  return (
    <span className="inline-flex items-baseline gap-1">
      <span className="text-black">{hours}</span>
      <span className="text-[#6B7280]">hrs</span>
      <span className="text-black">{minutes}</span>
      <span className="text-[#6B7280]">mins</span>
    </span>
  );
}

export function ApplicantScheduleTab({
  shifts = [], shiftsFailed = false,
  todayAttendance,
  activeAttendance,
  recentAttendance,
  appointment,
  selectedSlot,
  availableSlots,
  interviews = [],
  selectedSlotId,
  rescheduleReason,
  showRescheduleReason,
  requestingSchedule,
  requestingReschedule,
  attendanceSubmitting,
  onSelectedSlotIdChange,
  onRescheduleReasonChange,
  onShowRescheduleReasonChange,
  onRequestSchedule,
  onRequestReschedule,
  onAttendanceAction,
  scheduleView = "attendance",
}: Props) {
  const [now, setNow] = useState(() => Date.now());
  const isCalendarView = scheduleView === "calendar";
  const currentSession = activeAttendance ?? todayAttendance;
  const isClockedIn = activeAttendance?.status === "clocked_in";
  const isOnBreak = Boolean(isClockedIn && activeAttendance?.break_started_at);
  const isCompleted = !isClockedIn && todayAttendance?.status === "clocked_out";

  useEffect(() => {
    if (!isClockedIn) return;
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [isClockedIn]);

  const timerSeconds = useMemo(() => {
    if (!currentSession?.clock_in_at) return 0;
    if (isCompleted && currentSession.total_seconds != null) return currentSession.total_seconds;
    if (isClockedIn) {
      const start = new Date(currentSession.clock_in_at).getTime();
      const elapsed = Math.max(0, Math.floor((now - start) / 1000));
      const completedBreak = Math.max(0, Number(currentSession.break_seconds ?? 0) || 0);
      const openBreak = currentSession.break_started_at
        ? Math.max(0, Math.floor((now - new Date(currentSession.break_started_at).getTime()) / 1000))
        : 0;
      return Math.max(0, elapsed - completedBreak - openBreak);
    }
    return 0;
  }, [currentSession, isClockedIn, isCompleted, now]);

  const timerStatusLabel = isCompleted
    ? "COMPLETED"
    : isOnBreak
      ? "ON BREAK"
      : isClockedIn
        ? "IN PROGRESS"
        : "UPCOMING";
  const recentLog = recentAttendance[0] ?? currentSession;
  const scheduleDate = appointment?.confirmed_starts_at ?? selectedSlot?.starts_at ?? null;
  const chosenSlot = availableSlots.find((slot) => slot.id === selectedSlotId);
  const slotLabel = (slot: AppointmentSlot) =>
    formatScheduleDate(slot.starts_at) + " - " + meetingTypeLabel(slot.meeting_type);
  const scheduleEnd = appointment?.confirmed_ends_at ?? selectedSlot?.ends_at ?? null;
  const scheduleMeetingType = appointment?.meeting_type ?? selectedSlot?.meeting_type ?? null;
  const scheduleLocation = appointment?.location ?? selectedSlot?.location ?? null;

  const upcomingAppointments = useMemo(() => {
    if (!appointment) return [];
    return [appointment];
  }, [appointment]);

  const today = shiftDate(new Date());
  const todayShifts = shifts.filter(shift => shift.workDate === today);
  const upcomingShifts = shifts.filter(shift => shift.workDate > today);
  const renderShift = (shift: WorkerScheduleEvent) => (
    <ScheduleRow key={shift.id} date={shift.workDate} time={shift.timeRange}
      address={shift.facility ?? "—"} position={shift.title} manager="—" />
  );
  const hasTodaySchedule = Boolean(appointment && scheduleDate);
  const hasUpcomingSchedules = upcomingAppointments.length > 0;

  const upcomingInterviews = useMemo(
    () =>
      interviews.filter((item) => {
        if (item.status === "cancelled" || item.status === "completed") return false;
        const end = item.endsAt ?? item.startsAt;
        return new Date(end).getTime() >= Date.now();
      }),
    [interviews]
  );
  const pastInterviews = useMemo(
    () => interviews.filter((item) => !upcomingInterviews.includes(item)),
    [interviews, upcomingInterviews]
  );

  return (
    <div className={`${WORKER_PORTAL_PAGE_PAD_CLASS} pb-8`}>
      <div className={`${WORKER_SCHEDULE_CARD_CLASS} p-5`}>
        <div>
          <h1 className={WORKER_SCHEDULE_TITLE_CLASS} style={WORKER_SCHEDULE_TITLE_STYLE}>
            {isCalendarView ? "Schedule" : "Time Tracking"}
          </h1>
          <p className={WORKER_SCHEDULE_SUBTITLE_CLASS} style={WORKER_SCHEDULE_SUBTITLE_STYLE}>
            {isCalendarView
              ? "Manage Schedules & Appointments"
              : "Easily track your work hours, monitor attendance, and keep your timesheets accurate."}
          </p>
        </div>

        <div id="worker-schedule-attendance" className="mt-5 grid gap-5 lg:grid-cols-3">
          <div className={WORKER_SCHEDULE_CARD_CLASS}>
            <SectionHeader icon={<WorkerBrandedIcon src={WORKER_ICONS.timer} />} title="Timer" />
            <div className="flex flex-col items-center px-4 py-6">
              <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#94A3B8]">
                {timerStatusLabel}
              </p>
              <p className="mt-2 font-semibold tabular-nums text-[36px] leading-9 text-black">
                {formatTimer(timerSeconds)}
              </p>
              <div className="worker-timer-actions mt-5 flex flex-wrap items-center justify-center gap-2" aria-busy={attendanceSubmitting}>
                {isClockedIn ? (
                  <button
                    type="button"
                    disabled={attendanceSubmitting}
                    onClick={() => onAttendanceAction(isOnBreak ? "break_end" : "break_start")}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#E8EDF5] px-4 text-[12px] font-semibold text-[#475569] transition hover:bg-[#DCE3EE] disabled:opacity-60"
                  >
                    {isOnBreak ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                    {attendanceSubmitting ? "Saving..." : isOnBreak ? "Resume" : "Break"}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#E8EDF5] px-4 text-[12px] font-semibold text-[#475569] opacity-80"
                  >
                    <Pause className="h-4 w-4" />
                    Break
                  </button>
                )}
                {isClockedIn ? (
                  <button
                    type="button"
                    disabled={attendanceSubmitting}
                    onClick={() => onAttendanceAction("clock_out")}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[color:var(--brand-primary)] px-4 text-[12px] font-semibold text-white transition hover:brightness-90 disabled:opacity-60"
                  >
                    <Square className="h-4 w-4" />
                    {attendanceSubmitting ? "Saving..." : "Clock Out"}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={attendanceSubmitting}
                    onClick={() => onAttendanceAction("clock_in")}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[color:var(--brand-primary)] px-4 text-[12px] font-semibold text-white transition hover:brightness-90 disabled:opacity-60"
                  >
                    {attendanceSubmitting ? (
                      <LoaderCircle aria-hidden className="h-4 w-4 motion-safe:animate-spin" />
                    ) : (
                      <Play className="h-4 w-4" />
                    )}
                    {attendanceSubmitting ? "Verifying..." : isCompleted ? "Clock-In Again" : "Clock-In"}
                  </button>
                )}
              </div>
            </div>
          </div>

          <ClockCard
            title="Clock-In"
            timeLabel="Clock-in time:"
            icon={<WorkerBrandedIcon src={WORKER_ICONS.clockIn} />}
            timeIso={currentSession?.clock_in_at}
            totalSeconds={
              currentSession?.clock_in_at && isCompleted ? currentSession.total_seconds : null
            }
            ip={currentSession?.clock_in_ip}
            location={locationDisplay(
              currentSession?.clock_in_address,
              currentSession?.clock_in_latitude,
              currentSession?.clock_in_longitude
            )}
          />

          <ClockCard
            title="Clock Out"
            timeLabel="Clock-out time:"
            icon={<WorkerBrandedIcon src={WORKER_ICONS.clockOut} />}
            timeIso={isCompleted ? currentSession?.clock_out_at : null}
            totalSeconds={isCompleted ? currentSession?.total_seconds : null}
            ip={isCompleted ? currentSession?.clock_out_ip : null}
            location={
              isCompleted
                ? locationDisplay(
                    currentSession?.clock_out_address,
                    currentSession?.clock_out_latitude,
                    currentSession?.clock_out_longitude
                  )
                : null
            }
          />
        </div>

        <div className={`${WORKER_SCHEDULE_CARD_CLASS} mt-5`}>
          {recentLog ? (
            <div className="worker-recent-log">
              <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 border-b border-[#E5E7EB] px-4 py-3 text-[10px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                <span>Date/time</span>
                <span>Status</span>
                <span className="text-right">Total</span>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 px-4 py-3 text-[12px] text-[#374151]">
                <div className="min-w-0">
                  <span className="block sm:inline">
                    {formatDateOnly(recentLog.clock_out_at ?? recentLog.clock_in_at)}
                  </span>
                  <span className="mx-1 hidden sm:inline" aria-hidden>
                    •
                  </span>
                  <span className="block text-[#64748B] sm:inline sm:text-inherit">
                    <TimeValue iso={recentLog.clock_out_at ?? recentLog.clock_in_at} />
                  </span>
                </div>
                <span className="inline-flex shrink-0 whitespace-nowrap rounded-md border border-[#E5E7EB] bg-[#F8FAFC] px-2 py-1 text-[11px] font-semibold text-[#374151] sm:px-2.5 sm:text-[12px]">
                  {recentLog.status === "clocked_out"
                    ? "Clocked out"
                    : recentLog.break_started_at
                      ? "On break"
                      : "Clocked in"}
                </span>
                <div className="justify-self-end whitespace-nowrap">
                  <span className="mr-2 hidden text-slate-500">Total</span>
                  <DurationValue seconds={recentLog.total_seconds} />
                </div>
              </div>
            </div>
          ) : (
            <p className="px-4 py-5 text-center text-[13px] text-[#64748B]">No recent time entries.</p>
          )}
        </div>

        <div id="worker-schedule-calendar" className={`${WORKER_SCHEDULE_CARD_CLASS} mt-5`}>
          <SectionHeader icon={<WorkerBrandedIcon src={WORKER_ICONS.timer} />} title="Schedules" />

          <ScheduleTableSection
            title="Today"
            hasData={hasTodaySchedule || todayShifts.length > 0}
            emptyMessage={shiftsFailed ? "Could not load shifts." : EMPTY_SCHEDULE_MESSAGE}
          >
            {todayShifts.map(renderShift)}
            {hasTodaySchedule && appointment ? (
              <ScheduleRow
                date={formatDateOnly(scheduleDate)}
                time={formatTimeRange(scheduleDate, scheduleEnd)}
                address={scheduleLocation ?? meetingTypeLabel(scheduleMeetingType)}
                position={scheduleStatusLabel(appointment.status)}
                manager="Recruiter"
              />
            ) : null}
          </ScheduleTableSection>

          <div className="mx-4 border-t border-[#E5E7EB]" />

          <ScheduleTableSection
            title="Upcoming"
            hasData={hasUpcomingSchedules || upcomingShifts.length > 0}
            emptyMessage={shiftsFailed ? "Could not load shifts." : "No upcoming schedules."}
          >
            {upcomingShifts.map(renderShift)}
            {hasUpcomingSchedules
              ? upcomingAppointments.map((item) => {
                  const starts = item.confirmed_starts_at ?? selectedSlot?.starts_at;
                  const ends = item.confirmed_ends_at ?? selectedSlot?.ends_at;
                  return (
                    <ScheduleRow
                      key={item.id}
                      date={formatDateOnly(starts)}
                      time={formatTimeRange(starts, ends)}
                      address={item.location ?? meetingTypeLabel(item.meeting_type)}
                      position={scheduleStatusLabel(item.status)}
                      manager="Recruiter"
                    />
                  );
                })
              : null}
          </ScheduleTableSection>

          <div className="border-t border-[#E5E7EB] px-4 py-4">
            <form
              onSubmit={onRequestSchedule}
              className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-end"
            >
              {availableSlots.length ? (
                <label className="relative flex min-h-11 min-w-0 items-center justify-between gap-2 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm focus-within:ring-2 focus-within:ring-[color:var(--brand-secondary)] sm:max-w-md">
                  <span aria-hidden="true">{chosenSlot ? slotLabel(chosenSlot) : "Choose a time slot"}</span>
                  <ChevronDown size={16} className="shrink-0" aria-hidden />
                  <select
                    aria-label="Available time slot"
                    value={selectedSlotId}
                    onChange={(event) => onSelectedSlotIdChange(event.target.value)}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  >
                    <option value="">Choose a time slot</option>
                    {availableSlots.map((slot) => (
                      <option key={slot.id} value={slot.id}>{slotLabel(slot)}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className="text-center text-sm text-slate-500">No available time slots.</p>
              )}
              <button
                type="submit"
                disabled={!chosenSlot || requestingSchedule}
                className={`${WORKER_SCHEDULE_ACTION_CONTROL_CLASS} inline-flex items-center justify-center bg-[color:var(--brand-primary)] px-4 text-[14px] font-semibold leading-5 text-white transition hover:brightness-90 disabled:opacity-60`}
                style={WORKER_SECTION_TITLE_STYLE}
              >
                {requestingSchedule ? "Requesting..." : "Request Schedule"}
              </button>
            </form>

            {appointment && appointment.status !== "cancelled" ? (
              <div className="mt-3">
                {!showRescheduleReason ? (
                  <button
                    type="button"
                    onClick={() => onShowRescheduleReasonChange(true)}
                    className="inline-flex h-9 items-center rounded-lg border border-[#E5E7EB] px-4 text-[13px] font-semibold text-[#475569]"
                  >
                    Request Reschedule
                  </button>
                ) : (
                  <form onSubmit={onRequestReschedule} className="space-y-3">
                    <textarea
                      value={rescheduleReason}
                      onChange={(event) => onRescheduleReasonChange(event.target.value)}
                      placeholder="Add a short reason for requesting a new schedule."
                      rows={3}
                      className="w-full resize-none rounded-lg border border-[#E5E7EB] px-3 py-2 text-[13px] outline-none focus:border-[color:var(--brand-primary)]"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onShowRescheduleReasonChange(false);
                          onRescheduleReasonChange("");
                        }}
                        className="inline-flex h-9 items-center rounded-lg border border-[#E5E7EB] px-4 text-[13px] font-semibold text-[#64748B]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={!rescheduleReason.trim() || requestingReschedule}
                        className="inline-flex h-9 items-center rounded-lg bg-[color:var(--brand-primary)] px-4 text-[13px] font-semibold text-white transition hover:brightness-90 disabled:opacity-60"
                      >
                        {requestingReschedule ? "Sending..." : "Request Reschedule"}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ) : null}
          </div>
        </div>

        <div className={`${WORKER_SCHEDULE_CARD_CLASS} mt-5`}>
          <SectionHeader icon={<WorkerBrandedIcon src={WORKER_ICONS.timer} />} title="Appointments / Interviews" />

          <InterviewTableSection
            title="Upcoming"
            interviews={upcomingInterviews}
            emptyMessage="No upcoming interviews."
          />

          {pastInterviews.length > 0 ? (
            <>
              <div className="mx-4 border-t border-[#E5E7EB]" />
              <InterviewTableSection
                title="Past"
                interviews={pastInterviews}
                emptyMessage={EMPTY_SCHEDULE_MESSAGE}
              />
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function ClockCard({
  title,
  timeLabel,
  icon,
  timeIso,
  totalSeconds,
  ip,
  location,
}: {
  title: string;
  timeLabel: string;
  icon: React.ReactNode;
  timeIso?: string | null;
  totalSeconds?: number | null;
  ip?: string | null;
  location?: string | null;
}) {
  const date = formatDateOnly(timeIso);
  const hasData = Boolean(timeIso);

  return (
    <div className={WORKER_SCHEDULE_CARD_CLASS}>
      <SectionHeader icon={icon} title={title} />
      <div className="space-y-3 p-4 text-[12px]">
        <DetailRow
          label={timeLabel}
          value={
            hasData ? (
              <>
                {date} <span className="text-[#374151]">•</span> <TimeValue iso={timeIso} />
              </>
            ) : (
              <span className="text-[#94A3B8]">—</span>
            )
          }
        />
        <DetailRow
          label="Total hours:"
          value={hasData ? <DurationValue seconds={totalSeconds} /> : <span className="text-[#94A3B8]">—</span>}
        />
        <DetailRow
          label="IP Address:"
          value={ip ?? <span className="text-[#94A3B8]">—</span>}
        />
        <DetailRow
          label="Location:"
          value={
            <span className={hasData ? "text-[#6B7280]" : "text-[#94A3B8]"}>{location ?? "—"}</span>
          }
        />
      </div>
    </div>
  );
}

function ScheduleTableSection({
  title,
  hasData,
  emptyMessage,
  children,
}: {
  title: string;
  hasData: boolean;
  emptyMessage: string;
  children: React.ReactNode;
}) {
  return (
    <div className="px-4 py-2.5">
      <p className="px-3 py-2 text-[14px] font-semibold text-black">{title}</p>
      {hasData ? (
        <div className="overflow-x-auto">
          <div className="worker-bookings min-w-[760px]">
            <div className="grid grid-cols-[120px_120px_1fr_150px_150px_100px] gap-2 px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#94A3B8]">
              <span>Date</span>
              <span>Time</span>
              <span>Address</span>
              <span>Position</span>
              <span>Manager</span>
              <span />
            </div>
            {children}
          </div>
        </div>
      ) : (
        <p className="px-3 py-4 text-center text-[13px] text-[#64748B]">{emptyMessage}</p>
      )}
    </div>
  );
}

const INTERVIEW_GRID_CLASS = "grid grid-cols-[130px_140px_minmax(160px,1fr)_minmax(160px,1fr)_130px] gap-2";

function interviewLocationLabel(interview: WorkerInterview): string {
  if (interview.location) return interview.location;
  if (interview.meetingType) return meetingTypeLabel(interview.meetingType);
  return "—";
}

function InterviewTableSection({
  title,
  interviews,
  emptyMessage,
}: {
  title: string;
  interviews: WorkerInterview[];
  emptyMessage: string;
}) {
  return (
    <div className="px-4 py-2.5">
      <p className="px-3 py-2 text-[14px] font-semibold text-black">{title}</p>
      {interviews.length > 0 ? (
        <div className="overflow-x-auto">
          <div className="worker-bookings min-w-[760px]">
            <div
              className={`${INTERVIEW_GRID_CLASS} px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#94A3B8]`}
            >
              <span>Date</span>
              <span>Time</span>
              <span>Job</span>
              <span>Location</span>
              <span>Status</span>
            </div>
            {interviews.map((interview) => (
              <div
                key={interview.id}
                className={`${INTERVIEW_GRID_CLASS} border-t border-[#F1F5F9] px-3 py-2.5 text-[12px] text-[#374151]`}
              >
                <span data-label="Date">{formatDateOnly(interview.startsAt)}</span>
                <span data-label="Time">{formatTimeRange(interview.startsAt, interview.endsAt)}</span>
                <span data-label="Job" className="min-w-0">
                  <span className="block truncate font-medium text-[#012352]">
                    {interview.jobTitle || interview.title}
                  </span>
                  {interview.jobTitle ? (
                    <span className="block truncate text-[11px] text-[#6B7280]">
                      {interview.title}
                    </span>
                  ) : null}
                </span>
                <span data-label="Location" className="min-w-0">
                  <span className="block truncate text-[#4B5563]">
                    {interviewLocationLabel(interview)}
                  </span>
                  {interview.meetingLink ? (
                    <span className="mt-0.5 inline-flex min-w-0 items-center gap-1">
                      <Link2 className="h-3.5 w-3.5 shrink-0 text-[color:var(--brand-primary)]" />
                      <a
                        href={interview.meetingLink}
                        target="_blank"
                        rel="noreferrer"
                        className="truncate text-[11px] text-[color:var(--brand-primary)] underline-offset-2 hover:underline"
                      >
                        Join meeting
                      </a>
                    </span>
                  ) : null}
                </span>
                <span data-label="Status">
                  <span className="inline-flex rounded-lg border border-[#E2E8F0] px-2 py-1 text-[10px] font-semibold text-[#475569]">
                    {interviewStatusLabel(interview.status)}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p className="px-3 py-4 text-center text-[13px] text-[#64748B]">{emptyMessage}</p>
      )}
    </div>
  );
}

function ScheduleRow({
  date,
  time,
  address,
  position,
  manager,
}: {
  date: string;
  time: string;
  address: string;
  position: string;
  manager: string;
}) {
  return (
    <div className="grid grid-cols-[120px_120px_1fr_150px_150px_100px] gap-2 border-t border-[#F1F5F9] px-3 py-2.5 text-[12px] text-[#374151]">
      <span data-label="Date">{date}</span>
      <span data-label="Time">{time}</span>
      <span data-label="Address" className="truncate text-[#4B5563]">{address}</span>
      <span data-label="Position">{position}</span>
      <span data-label="Manager">{manager}</span>
      <span className="text-right">
        <span className="inline-flex rounded-lg border border-[#E2E8F0] px-2 py-1 text-[10px] font-semibold text-[#475569]">
          Details
        </span>
      </span>
    </div>
  );
}

