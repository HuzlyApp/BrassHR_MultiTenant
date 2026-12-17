"use client";

import Link from "next/link";
import { CoverageMiniBar, CoverageToggle } from "@/app/admin_recruiter/scheduling/ScheduleCoverageGrid";
import { adminWorkerProfileHref } from "@/app/admin_recruiter/workers/worker-profile-links";
import type { OffRecord } from "@/app/api/admin/scheduling/who-is-off/route";
import { easternDateString, formatEastern } from "@/lib/datetime/eastern";
import type { EmployeeScheduleEmployee, EmployeeScheduleShift } from "@/lib/scheduling/employee-schedule";
import { shiftIntervalMinutes } from "@/lib/scheduling/employee-schedule";
import { coverageLevel, overtimeHours, positionAbbreviation, shortShiftRange, type CoverageStats } from "@/lib/scheduling/schedule-coverage";

const HEADER_BAR: Record<"full" | "partial" | "gap" | "empty", { bg: string; text: string; edge: string }> = {
  full: { bg: "#ECFDF5", text: "#047857", edge: "#047857" },
  partial: { bg: "#FFF7ED", text: "#C2410C", edge: "#F97316" },
  gap: { bg: "#FEF2F2", text: "#B91C1C", edge: "#EF4444" },
  empty: { bg: "#F1F5F9", text: "#64748B", edge: "#CBD5E1" },
};

const AVATAR_COLORS = ["#1D4ED8", "#7C3AED", "#C2410C", "#0F766E", "#BE123C", "#A16207", "#0369A1"];

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function avatarColor(id: string) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

function workerHours(shifts: EmployeeScheduleShift[]) {
  return (
    shifts.reduce((minutes, shift) => {
      const interval = shiftIntervalMinutes({ ...shift, workDate: shift.workDate.slice(0, 10) });
      return minutes + (interval ? interval.end - interval.start : 0);
    }, 0) / 60
  );
}

type ScheduleWorkersGridProps = {
  days: Date[];
  employees: EmployeeScheduleEmployee[];
  shifts: EmployeeScheduleShift[];
  offRecords: OffRecord[];
  coverageSummaryOn: boolean;
  showCoverageToggle: boolean;
  coverageDayStats: CoverageStats[];
  onCoverageSummaryChange: (on: boolean) => void;
  onOpenShift: (shift: EmployeeScheduleShift) => void;
  onAddShift: (workerId: string, dateKey: string) => void;
};

export default function ScheduleWorkersGrid({
  days,
  employees,
  shifts,
  offRecords,
  coverageSummaryOn,
  showCoverageToggle,
  coverageDayStats,
  onCoverageSummaryChange,
  onOpenShift,
  onAddShift,
}: ScheduleWorkersGridProps) {
  const compact = days.length > 7;
  const todayKey = easternDateString(new Date());
  const groups = new Map<string, EmployeeScheduleEmployee[]>();
  for (const employee of employees) {
    const role = employee.jobRole?.trim() || "Unassigned";
    groups.set(role, [...(groups.get(role) ?? []), employee]);
  }

  const shiftsByWorkerDay = new Map<string, EmployeeScheduleShift[]>();
  for (const shift of shifts) {
    if (!shift.workerId) continue;
    const key = `${shift.workerId}|${shift.workDate.slice(0, 10)}`;
    shiftsByWorkerDay.set(key, [...(shiftsByWorkerDay.get(key) ?? []), shift]);
  }

  const offFor = (employee: EmployeeScheduleEmployee, dateKey: string) =>
    offRecords.find((record) => {
      const ids = new Set([employee.id, employee.profileId].filter(Boolean));
      return ids.has(record.workerId) && dateKey >= record.startDate.slice(0, 10) && dateKey <= record.endDate.slice(0, 10);
    });

  return (
    <div className="overflow-x-auto">
      <div
        className="grid bg-[#F8FAFC]"
        style={{
          gridTemplateColumns: `${compact ? 176 : 200}px repeat(${days.length}, minmax(${compact ? 56 : 124}px, 1fr)) ${compact ? 70 : 86}px`,
          minWidth: compact ? 1150 : 1180,
        }}
      >
        <div className="sticky top-0 z-20 flex flex-col items-start justify-center gap-1 bg-[#F8FAFC] px-2 py-3 text-[11px] font-semibold uppercase tracking-[0.6px] text-[#64748B]">
          <span>Worker</span>
          {showCoverageToggle ? <CoverageToggle on={coverageSummaryOn} onToggle={() => onCoverageSummaryChange(!coverageSummaryOn)} /> : null}
        </div>
        {days.map((day, index) => {
          const key = easternDateString(day);
          const isToday = key === todayKey;
          return (
            <div key={key} className="sticky top-0 z-20 border-b border-[#E2E8F0] bg-[#F8FAFC] px-1 py-3 text-center">
              <div className="text-[11px] font-semibold uppercase tracking-[0.6px] text-[#64748B]">{formatEastern(day, { weekday: compact ? "narrow" : "short" })}</div>
              <div
                className={`mx-auto mt-0.5 inline-block min-w-8 rounded-full px-1.5 font-bold leading-7 ${compact ? "text-sm" : "text-lg"} ${isToday ? "text-white" : "text-[#0F172A]"}`}
                style={isToday ? { backgroundColor: "var(--brand-secondary,#012352)" } : undefined}
              >
                {formatEastern(day, { day: "numeric" })}
              </div>
              {showCoverageToggle && !coverageSummaryOn ? (
                <CoverageMiniBar stats={coverageDayStats[index]} onOpen={() => onCoverageSummaryChange(true)} />
              ) : null}
            </div>
          );
        })}
        <div className="sticky top-0 z-20 bg-[#F8FAFC] px-2 py-3 text-center text-[11px] font-semibold uppercase tracking-[0.6px] text-[#64748B]">Hours</div>

        {showCoverageToggle && coverageSummaryOn ? (
          <>
            <div className="flex items-center bg-[#F8FAFC] px-2 py-1.5 text-[11px] font-semibold text-[#64748B]">Coverage</div>
            {coverageDayStats.map((stats, index) => {
              const theme = HEADER_BAR[coverageLevel(stats.need, stats.filled)];
              return (
                <div key={`${easternDateString(days[index])}-cov`} className="bg-[#F8FAFC] px-1.5 py-1.5">
                  <div
                    className={`flex flex-col justify-center gap-0.5 rounded-[7px] px-2 py-1.5 text-[11px] font-bold leading-snug ${compact ? "min-h-[32px]" : "min-h-[48px]"}`}
                    style={{ backgroundColor: theme.bg, color: theme.text, boxShadow: `inset 0 -3px 0 ${theme.edge}` }}
                  >
                    <span className="truncate">{stats.need ? `${stats.pct}%${compact ? "" : " filled"}` : "–"}</span>
                    {!compact ? (
                      <span className="truncate font-medium opacity-85">
                        {stats.need ? (stats.open ? `${stats.open} to cover` : "fully covered") : "No shifts"}
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
            <div className="bg-[#F8FAFC]" />
          </>
        ) : null}

        {employees.length === 0 ? (
          <div className="col-span-full px-4 py-12 text-center text-sm text-[#64748B]">
            No employees to schedule yet. Employees appear here after a candidate is converted.
          </div>
        ) : null}

        {[...groups.entries()].map(([role, workers]) => (
          <div key={role} className="contents">
            <div className="col-span-full flex items-center gap-2 bg-[#F8FAFC] px-2 py-2.5">
              <h3 className="text-sm font-semibold text-[#0F172A]">{role}</h3>
              <span className="text-xs text-[#64748B]">
                {workers.length} worker{workers.length === 1 ? "" : "s"}
              </span>
            </div>
            {workers.map((employee) => {
              const workerShifts = shifts.filter((shift) => shift.workerId === employee.id);
              const hours = Math.round(workerHours(workerShifts) * 10) / 10;
              const overtime = overtimeHours(workerShifts);
              return (
                <div key={employee.id} className="contents">
                  <div className="flex items-center gap-2 border-l border-t border-[#E2E8F0] bg-white px-2.5 py-2">
                    <span
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                      style={{ backgroundColor: avatarColor(employee.id) }}
                    >
                      {initials(employee.name)}
                    </span>
                    <div className="min-w-0">
                      <Link
                        href={adminWorkerProfileHref(employee.profileId || employee.id)}
                        className="block truncate text-sm font-semibold text-[#0F172A] hover:underline"
                      >
                        {employee.name}
                      </Link>
                      <div className="truncate text-[11px] text-[#64748B]">{employee.jobRole}</div>
                    </div>
                  </div>
                  {days.map((day) => {
                    const dateKey = easternDateString(day);
                    const dayShifts = shiftsByWorkerDay.get(`${employee.id}|${dateKey}`) ?? [];
                    const off = offFor(employee, dateKey);
                    return (
                      <div key={dateKey} className="flex min-h-[58px] flex-col gap-1 border-r border-t border-[#F1F5F9] bg-white p-1">
                        {dayShifts.map((shift) => (
                          <button
                            key={shift.id}
                            type="button"
                            onClick={() => onOpenShift(shift)}
                            className="flex cursor-pointer items-center gap-1.5 rounded-[7px] border border-[#E2E8F0] border-l-4 bg-white px-1.5 py-1 text-left hover:shadow-[0_2px_8px_rgba(15,23,42,0.14)]"
                            style={{ borderLeftColor: shift.workerId ? "#10B981" : "#EF4444" }}
                          >
                            <span className="truncate text-[12px] font-bold text-[#0F172A]">{shortShiftRange(shift.startTime, shift.endTime)}</span>
                            {!compact ? (
                              <span className="shrink-0 rounded-[5px] bg-[#EFF6FF] px-1.5 text-[10.5px] font-bold text-[#1D4ED8]">
                                {positionAbbreviation(shift.title)}
                              </span>
                            ) : null}
                          </button>
                        ))}
                        {off ? (
                          <div className="rounded-[7px] bg-[repeating-linear-gradient(-45deg,#F1F5F9,#F1F5F9_6px,#E2E8F0_6px,#E2E8F0_12px)] px-1.5 py-1 text-[11px] font-semibold text-[#64748B]">
                            {off.offType || "Time off"}
                          </div>
                        ) : null}
                        {!dayShifts.length && !off ? (
                          <button
                            type="button"
                            onClick={() => onAddShift(employee.id, dateKey)}
                            aria-label={`Add shift for ${employee.name} on ${dateKey}`}
                            className="group flex flex-1 cursor-pointer items-center justify-center rounded-[7px] text-lg text-transparent hover:bg-[#FAFBFD] hover:text-[color:var(--brand-primary,#BC8B41)]"
                          >
                            +
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                  <div className={`flex flex-col justify-center border-r border-t border-[#E2E8F0] bg-white px-2 py-2 font-bold ${overtime ? "text-[#B91C1C]" : "text-[#0F172A]"}`}>
                    {hours}h
                    <small className="text-[11px] font-medium text-[#64748B]">
                      {overtime ? `${overtime}h overtime` : compact ? "2 weeks" : hours >= 36 ? "near overtime" : "of 40h"}
                    </small>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
