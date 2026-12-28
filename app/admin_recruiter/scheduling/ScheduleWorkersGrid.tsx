"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Plus, StickyNote, X } from "lucide-react";
import { CoverageMiniBar, CoverageToggle } from "@/app/admin_recruiter/scheduling/ScheduleCoverageGrid";
import { adminWorkerProfileHref } from "@/app/admin_recruiter/workers/worker-profile-links";
import type { OffRecord } from "@/app/api/admin/scheduling/who-is-off/route";
import { easternDateString, formatEastern } from "@/lib/datetime/eastern";
import {
  effectiveShiftStatus,
  shiftAccentColor,
  shiftHasUnpublishedChange,
  shiftIntervalMinutes,
  type EmployeeScheduleEmployee,
  type EmployeeScheduleShift,
} from "@/lib/scheduling/employee-schedule";
import {
  coverageLevel,
  isShiftFilled,
  overtimeHours,
  positionAbbreviation,
  shortShiftRange,
  type CoverageStats,
} from "@/lib/scheduling/schedule-coverage";
import {
  positionBadgeTheme,
  workerAvatarColor,
  workerInitials,
} from "@/lib/scheduling/schedule-match";
import { useLazyReveal } from "@/lib/scheduling/use-lazy-reveal";

const BRAND_SECONDARY = "var(--brand-secondary,#012352)";
const BRAND_PRIMARY = "var(--brand-primary,#BC8B41)";

const HEADER_BAR: Record<"full" | "partial" | "gap" | "empty", { bg: string; text: string; edge: string }> = {
  full: { bg: "#ECFDF5", text: "#047857", edge: "#047857" },
  partial: { bg: "#FFF7ED", text: "#C2410C", edge: "#F97316" },
  gap: { bg: "#FEF2F2", text: "#B91C1C", edge: "#EF4444" },
  empty: { bg: "#F1F5F9", text: "#64748B", edge: "#CBD5E1" },
};

function workerHours(shifts: EmployeeScheduleShift[]) {
  return (
    shifts.reduce((minutes, shift) => {
      const interval = shiftIntervalMinutes({ ...shift, workDate: shift.workDate.slice(0, 10) });
      if (!interval) return minutes;
      const breakMins =
        typeof shift.unpaidBreakMinutes === "number" && Number.isFinite(shift.unpaidBreakMinutes)
          ? Math.max(0, shift.unpaidBreakMinutes)
          : 0;
      return minutes + Math.max(0, interval.end - interval.start - breakMins);
    }, 0) / 60
  );
}

type OpenAssignPopover = {
  employee: EmployeeScheduleEmployee;
  dateKey: string;
  x: number;
  y: number;
  openShifts: EmployeeScheduleShift[];
};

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
  onAssignOpenShift?: (shift: EmployeeScheduleShift, workerId: string) => Promise<void>;
  onMoveShift?: (shift: EmployeeScheduleShift, targetWorkerId: string, targetDateKey: string) => Promise<void>;
  dayNoteCountByDate?: Map<string, number>;
  onOpenDayNotes?: (dateKey: string) => void;
  forceCompact?: boolean;
  highlightUnconfirmed?: boolean;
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
  onAssignOpenShift,
  onMoveShift,
  dayNoteCountByDate,
  onOpenDayNotes,
  forceCompact = false,
  highlightUnconfirmed = true,
}: ScheduleWorkersGridProps) {
  const compact = forceCompact || days.length > 7;
  const todayKey = easternDateString(new Date());
  const [draggingShiftId, setDraggingShiftId] = useState<string | null>(null);
  const [dragOverCell, setDragOverCell] = useState<string | null>(null);
  const [openAssign, setOpenAssign] = useState<OpenAssignPopover | null>(null);
  const assignMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openAssign) return;
    const onPointerDown = (event: MouseEvent) => {
      if (assignMenuRef.current?.contains(event.target as Node)) return;
      setOpenAssign(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenAssign(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openAssign]);

  const { visibleCount, sentinelRef, hasMore } = useLazyReveal(
    employees.length,
    24,
    employees.map((employee) => employee.id).join(","),
  );
  const visibleEmployees = useMemo(
    () => employees.slice(0, visibleCount),
    [employees, visibleCount],
  );
  const groups = useMemo(() => {
    const map = new Map<string, EmployeeScheduleEmployee[]>();
    for (const employee of visibleEmployees) {
      const role = employee.jobRole?.trim() || "Unassigned";
      map.set(role, [...(map.get(role) ?? []), employee]);
    }
    return map;
  }, [visibleEmployees]);
  const roleCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const employee of employees) {
      const role = employee.jobRole?.trim() || "Unassigned";
      map.set(role, (map.get(role) ?? 0) + 1);
    }
    return map;
  }, [employees]);

  const shiftsByWorkerDay = useMemo(() => {
    const map = new Map<string, EmployeeScheduleShift[]>();
    for (const shift of shifts) {
      if (!shift.workerId) continue;
      const key = `${shift.workerId}|${shift.workDate.slice(0, 10)}`;
      map.set(key, [...(map.get(key) ?? []), shift]);
    }
    return map;
  }, [shifts]);

  const openShiftsByDay = useMemo(() => {
    const map = new Map<string, EmployeeScheduleShift[]>();
    for (const shift of shifts) {
      if (isShiftFilled(shift)) continue;
      const key = shift.workDate.slice(0, 10);
      map.set(key, [...(map.get(key) ?? []), shift]);
    }
    return map;
  }, [shifts]);

  const shiftById = useMemo(() => new Map(shifts.map((shift) => [shift.id, shift])), [shifts]);

  const offFor = (employee: EmployeeScheduleEmployee, dateKey: string) =>
    offRecords.find((record) => {
      const ids = new Set([employee.id, employee.profileId].filter(Boolean));
      return (
        ids.has(record.workerId) &&
        dateKey >= record.startDate.slice(0, 10) &&
        dateKey <= record.endDate.slice(0, 10)
      );
    });

  const roleMatchesShift = (employee: EmployeeScheduleEmployee, shift: EmployeeScheduleShift) => {
    const role = employee.jobRole.trim().toLowerCase();
    const title = shift.title.trim().toLowerCase();
    if (!role || !title) return true;
    return (
      role === title ||
      title.includes(role) ||
      role.includes(title) ||
      positionAbbreviation(employee.jobRole) === positionAbbreviation(shift.title)
    );
  };

  const handleEmptyCellClick = (
    event: React.MouseEvent<HTMLButtonElement>,
    employee: EmployeeScheduleEmployee,
    dateKey: string
  ) => {
    const dayOpen = [...(openShiftsByDay.get(dateKey) ?? [])].sort((left, right) => {
      const leftMatch = roleMatchesShift(employee, left) ? 0 : 1;
      const rightMatch = roleMatchesShift(employee, right) ? 0 : 1;
      return leftMatch - rightMatch || left.startTime.localeCompare(right.startTime);
    });
    const rect = event.currentTarget.getBoundingClientRect();
    setOpenAssign({
      employee,
      dateKey,
      x: Math.max(8, Math.min(rect.left, window.innerWidth - 300)),
      y: Math.min(rect.bottom + 4, window.innerHeight - 280),
      openShifts: dayOpen,
    });
  };

  return (
    <div className="relative">
      <div
        className="grid bg-[#F8FAFC]"
        style={{
          gridTemplateColumns: `${compact ? 176 : 200}px repeat(${days.length}, minmax(${compact ? 56 : 124}px, 1fr)) ${compact ? 70 : 86}px`,
          minWidth: compact ? 1150 : 1180,
        }}
      >
        <div className="sticky left-0 top-0 z-30 flex flex-col items-start justify-center gap-1 border-b border-[#E2E8F0] bg-[#F8FAFC] px-2 py-3 text-[11px] font-semibold uppercase tracking-[0.6px] text-[#64748B]">
          <span>Worker</span>
          {showCoverageToggle ? (
            <CoverageToggle
              on={coverageSummaryOn}
              onToggle={() => onCoverageSummaryChange(!coverageSummaryOn)}
            />
          ) : null}
        </div>

        {days.map((day, index) => {
          const key = easternDateString(day);
          const isToday = key === todayKey;
          const noteCount = dayNoteCountByDate?.get(key) ?? 0;
          return (
            <div
              key={key}
              className="group/hdr relative sticky top-0 z-20 border-b border-[#E2E8F0] bg-[#F8FAFC] px-1 py-3 text-center"
            >
              {onOpenDayNotes ? (
                <button
                  type="button"
                  onClick={() => onOpenDayNotes(key)}
                  aria-label={noteCount > 0 ? `Day notes (${noteCount}) on ${key}` : `Add day note on ${key}`}
                  title={noteCount > 0 ? `${noteCount} day note${noteCount > 1 ? "s" : ""}` : "Add day note"}
                  className={`absolute right-1 top-1.5 inline-flex h-5 cursor-pointer items-center gap-0.5 rounded-full px-1 text-[10px] font-semibold transition ${
                    noteCount > 0
                      ? "bg-[#FEF3C7] text-[#B45309] hover:bg-[#FDE68A]"
                      : "text-[#94A3B8] opacity-0 hover:bg-[#E2E8F0]/70 hover:text-[#475569] group-hover/hdr:opacity-100 focus-visible:opacity-100"
                  }`}
                >
                  <StickyNote className="h-3 w-3" aria-hidden />
                  {noteCount > 0 ? <span>{noteCount}</span> : null}
                </button>
              ) : null}
              <div className="text-[11px] font-semibold uppercase tracking-[0.6px] text-[#64748B]">
                {formatEastern(day, { weekday: compact ? "narrow" : "short" })}
              </div>
              <div
                className={`mx-auto mt-0.5 inline-block min-w-8 rounded-full px-1.5 font-bold leading-7 ${
                  compact ? "text-sm" : "text-lg"
                } ${isToday ? "text-white" : "text-[#0F172A]"}`}
                style={isToday ? { backgroundColor: BRAND_SECONDARY } : undefined}
              >
                {formatEastern(day, { day: "numeric" })}
              </div>
              {showCoverageToggle && !coverageSummaryOn ? (
                <CoverageMiniBar
                  stats={coverageDayStats[index]}
                  onOpen={() => onCoverageSummaryChange(true)}
                />
              ) : null}
            </div>
          );
        })}

        <div className="sticky right-0 top-0 z-30 border-b border-[#E2E8F0] bg-[#F8FAFC] px-2 py-3 text-center text-[11px] font-semibold uppercase tracking-[0.6px] text-[#64748B]">
          Hours
        </div>

        {showCoverageToggle && coverageSummaryOn ? (
          <>
            <div className="sticky left-0 z-20 flex items-center border-b border-[#E2E8F0] bg-[#F8FAFC] px-2 py-1.5 text-[11px] font-semibold text-[#64748B]">
              Coverage
            </div>
            {coverageDayStats.map((stats, index) => {
              const theme = HEADER_BAR[coverageLevel(stats.need, stats.filled)];
              return (
                <div
                  key={`${easternDateString(days[index])}-cov`}
                  className="border-b border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-1.5"
                >
                  <div
                    className={`flex flex-col justify-center gap-0.5 rounded-[7px] px-2 py-1.5 text-[11px] font-bold leading-snug ${
                      compact ? "min-h-[32px]" : "min-h-[48px]"
                    }`}
                    style={{
                      backgroundColor: theme.bg,
                      color: theme.text,
                      boxShadow: `inset 0 -3px 0 ${theme.edge}`,
                    }}
                  >
                    <span className="truncate">
                      {stats.need ? `${stats.pct}%${compact ? "" : " filled"}` : "–"}
                    </span>
                    {!compact ? (
                      <span className="truncate font-medium opacity-85">
                        {stats.need
                          ? stats.open
                            ? `${stats.open} to cover`
                            : "fully covered"
                          : "No shifts"}
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
            <div className="sticky right-0 z-20 border-b border-[#E2E8F0] bg-[#F8FAFC]" />
          </>
        ) : null}

        {employees.length === 0 ? (
          <div className="col-span-full px-4 py-12 text-center text-sm text-[#64748B]">
            No employees to schedule yet. Employees appear here after a candidate is converted.
          </div>
        ) : null}

        {[...groups.entries()].map(([role, workers]) => (
          <div key={role} className="contents">
            <div className="col-span-full flex items-center gap-2 bg-[#F8FAFC] px-2.5 py-2.5">
              <h3 className="text-sm font-semibold text-[#0F172A]">{role}</h3>
              <span className="text-xs text-[#64748B]">
                {roleCounts.get(role) ?? workers.length} worker{(roleCounts.get(role) ?? workers.length) === 1 ? "" : "s"}
              </span>
            </div>
            {workers.map((employee) => {
              const workerShifts = shifts.filter((shift) => shift.workerId === employee.id);
              const hours = Math.round(workerHours(workerShifts) * 10) / 10;
              const overtime = overtimeHours(workerShifts);
              return (
                <div key={employee.id} className="contents">
                  <div className="sticky left-0 z-10 flex items-center gap-2 border-l border-t border-[#E2E8F0] bg-white px-2.5 py-2">
                    <span
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                      style={{ backgroundColor: workerAvatarColor(employee.id) }}
                    >
                      {workerInitials(employee.name)}
                    </span>
                    <div className="min-w-0">
                      <Link
                        href={adminWorkerProfileHref(employee.profileId || employee.id)}
                        className="block truncate text-sm font-semibold text-[#0F172A] hover:underline"
                      >
                        {employee.name}
                      </Link>
                      <div className="truncate text-[11px] text-[#64748B]">
                        {employee.jobRole}
                        {typeof employee.reliabilityScore === "number" ? ` · ${employee.reliabilityScore}` : ""}
                      </div>
                    </div>
                  </div>
                  {days.map((day) => {
                    const dateKey = easternDateString(day);
                    const cellId = `${employee.id}|${dateKey}`;
                    const dayShifts = shiftsByWorkerDay.get(cellId) ?? [];
                    const off = offFor(employee, dateKey);
                    const isDragOver = dragOverCell === cellId;
                    return (
                      <div
                        key={dateKey}
                        onDragOver={
                          onMoveShift && !off
                            ? (event) => {
                                event.preventDefault();
                                event.dataTransfer.dropEffect = "move";
                                if (dragOverCell !== cellId) setDragOverCell(cellId);
                              }
                            : undefined
                        }
                        onDragLeave={() => {
                          if (dragOverCell === cellId) setDragOverCell(null);
                        }}
                        onDrop={
                          onMoveShift
                            ? (event) => {
                                event.preventDefault();
                                setDragOverCell(null);
                                const shiftId = event.dataTransfer.getData("text/plain") || draggingShiftId;
                                setDraggingShiftId(null);
                                if (!shiftId) return;
                                const dragged = shiftById.get(shiftId);
                                if (dragged) void onMoveShift(dragged, employee.id, dateKey);
                              }
                            : undefined
                        }
                        style={
                          isDragOver
                            ? {
                                outline: `2px dashed ${BRAND_PRIMARY}`,
                                outlineOffset: "-3px",
                                backgroundColor: `color-mix(in srgb, ${BRAND_PRIMARY} 8%, white)`,
                              }
                            : undefined
                        }
                        className="flex min-h-[58px] flex-col gap-1 border-r border-t border-[#F1F5F9] bg-white p-1 transition-colors"
                      >
                        {dayShifts.map((shift) => {
                          const abbr = positionAbbreviation(shift.title);
                          const badge = positionBadgeTheme(abbr);
                          const shiftStatus = effectiveShiftStatus(shift);
                          const customColor = shiftAccentColor(shift);
                          const edgeColor =
                            shiftStatus === "callout"
                              ? "#DC2626"
                              : highlightUnconfirmed && shiftStatus === "unconfirmed"
                                ? "#F59E0B"
                                : customColor
                                  ? customColor
                                  : shift.workerId
                                    ? "#10B981"
                                    : "#EF4444";
                          return (
                            <button
                              key={shift.id}
                              type="button"
                              draggable={Boolean(onMoveShift)}
                              onDragStart={(event) => {
                                setDraggingShiftId(shift.id);
                                event.dataTransfer.setData("text/plain", shift.id);
                                event.dataTransfer.effectAllowed = "move";
                              }}
                              onDragEnd={() => {
                                setDraggingShiftId(null);
                                setDragOverCell(null);
                              }}
                              onClick={() => onOpenShift(shift)}
                              title={`${shortShiftRange(shift.startTime, shift.endTime)} · ${shift.title} · ${shift.facility}${onMoveShift ? " · Drag to reassign" : ""}`}
                              className={`flex items-center gap-1.5 rounded-[7px] border border-[#E2E8F0] border-l-4 bg-white px-1.5 py-1 text-left transition hover:shadow-[0_2px_8px_rgba(15,23,42,0.14)] ${
                                onMoveShift ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
                              } ${draggingShiftId === shift.id ? "opacity-45" : ""}`}
                              style={{ borderLeftColor: edgeColor }}
                            >
                              {highlightUnconfirmed && shiftStatus === "unconfirmed" ? (
                                <span
                                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#F59E0B]"
                                  title="Unconfirmed"
                                />
                              ) : null}
                              {shiftHasUnpublishedChange(shift) ? (
                                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#012352]" title="Unpublished" />
                              ) : null}
                              <span className="truncate text-[12px] font-bold text-[#0F172A]">
                                {shortShiftRange(shift.startTime, shift.endTime)}
                              </span>
                              {!compact ? (
                                <span
                                  className="shrink-0 rounded-[5px] px-1.5 text-[10.5px] font-bold"
                                  style={{ backgroundColor: badge.bg, color: badge.text }}
                                >
                                  {abbr}
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                        {off ? (
                          <div
                            title={`${off.offType || "Time off"}${off.allDay === false && off.startTime && off.endTime ? ` · ${shortShiftRange(off.startTime, off.endTime)}` : ""}${off.notes ? ` · ${off.notes}` : ""}`}
                            className="rounded-[7px] bg-[repeating-linear-gradient(-45deg,#F1F5F9,#F1F5F9_6px,#E2E8F0_6px,#E2E8F0_12px)] px-1.5 py-1 text-[11px] font-semibold text-[#64748B]"
                          >
                            {off.offType || "Time off"}
                            {!compact && off.allDay === false && off.startTime && off.endTime
                              ? ` ${shortShiftRange(off.startTime, off.endTime)}`
                              : ""}
                          </div>
                        ) : null}
                        {!dayShifts.length && !off ? (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              handleEmptyCellClick(event, employee, dateKey);
                            }}
                            aria-label={`Add shift for ${employee.name} on ${dateKey}`}
                            className="group flex flex-1 cursor-pointer items-center justify-center rounded-[7px] border border-dashed border-[#E2E8F0] text-sm font-semibold text-[#CBD5E1] hover:border-[color:var(--brand-primary,#BC8B41)] hover:bg-[#FAFBFD] hover:text-[color:var(--brand-primary,#BC8B41)]"
                          >
                            <span className="group-hover:hidden" aria-hidden>
                              --
                            </span>
                            <span className="hidden text-lg group-hover:inline" aria-hidden>
                              +
                            </span>
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                  <div
                    className={`sticky right-0 z-10 flex flex-col justify-center border-l border-r border-t border-[#E2E8F0] bg-white px-2 py-2 font-bold ${
                      overtime ? "text-[#B91C1C]" : "text-[#0F172A]"
                    }`}
                  >
                    {hours}h
                    <small className="text-[11px] font-medium text-[#64748B]">
                      {overtime
                        ? `${overtime}h overtime`
                        : compact
                          ? "2 weeks"
                          : hours >= 36
                            ? "near overtime"
                            : "of 40h"}
                    </small>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
        {hasMore ? (
          <div
            ref={sentinelRef}
            className="col-span-full px-3 py-4 text-center text-xs font-medium text-[#64748B]"
          >
            Loading more workers…
          </div>
        ) : null}
      </div>

      {/* Quick-assign open shift popover (prototype wassign) */}
      {openAssign && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={assignMenuRef}
              role="dialog"
              aria-label={`Open shifts for ${openAssign.employee.name}`}
              style={{ left: openAssign.x, top: openAssign.y }}
              className="fixed z-[70] w-[300px] rounded-[10px] border border-[#E2E8F0] bg-white p-1.5 shadow-[0_12px_32px_rgba(15,23,42,0.16)]"
            >
              <div className="flex items-start justify-between gap-2 px-2.5 pb-1 pt-1.5">
                <div className="min-w-0">
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.5px] text-[#64748B]">
                    Open shifts · {formatEastern(openAssign.dateKey, { month: "short", day: "numeric", year: "numeric" })}
                  </div>
                  <div className="truncate text-xs font-semibold text-[#0F172A]">
                    Assign to {openAssign.employee.name}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpenAssign(null)}
                  aria-label="Close open shifts menu"
                  className="cursor-pointer rounded p-0.5 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
              <div className="max-h-52 overflow-y-auto">
                {openAssign.openShifts.length === 0 ? (
                  <p className="px-2.5 py-2.5 text-xs text-[#64748B]">No open shifts on this day.</p>
                ) : null}
                {openAssign.openShifts.map((shift) => {
                  const abbr = positionAbbreviation(shift.title);
                  const badge = positionBadgeTheme(abbr);
                  const timeLabel = shortShiftRange(shift.startTime, shift.endTime);
                  return (
                    <button
                      key={shift.id}
                      type="button"
                      aria-label={`Assign ${timeLabel} ${shift.title} to ${openAssign.employee.name}`}
                      onClick={() => {
                        const targetWorkerId = openAssign.employee.id;
                        setOpenAssign(null);
                        void onAssignOpenShift?.(shift, targetWorkerId);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-[6px] px-2.5 py-2 text-left hover:bg-[#F1F5F9]"
                    >
                      <span
                        className="shrink-0 rounded-[5px] px-1.5 py-0.5 text-[10px] font-bold"
                        style={{ backgroundColor: badge.bg, color: badge.text }}
                      >
                        {abbr}
                      </span>
                      <span className="min-w-0 flex-1">
                        <b className="block truncate text-[13px] text-[#0F172A]">
                          {timeLabel} · {shift.facility || "No facility"}
                        </b>
                        <span className="block truncate text-[11px] text-[#64748B]">{shift.title}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="my-1 h-px bg-[#F1F5F9]" />
              <button
                type="button"
                onClick={() => {
                  const { employee, dateKey } = openAssign;
                  setOpenAssign(null);
                  onAddShift(employee.id, dateKey);
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-[6px] px-2.5 py-2 text-left text-[13px] font-semibold hover:bg-[#F1F5F9]"
                style={{ color: BRAND_SECONDARY }}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden />
                Create new shift for {openAssign.employee.name.split(" ")[0]}…
              </button>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
