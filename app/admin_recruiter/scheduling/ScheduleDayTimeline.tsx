"use client";

import { useMemo } from "react";
import { Plus } from "lucide-react";
import type { OffRecord } from "@/app/api/admin/scheduling/who-is-off/route";
import {
  addEasternDays,
  easternDateString,
  formatEastern,
  getEasternParts,
  startOfEasternDay,
  startOfEasternWeek,
} from "@/lib/datetime/eastern";
import {
  effectiveShiftStatus,
  shiftIntervalMinutes,
  type EmployeeScheduleEmployee,
  type EmployeeScheduleShift,
} from "@/lib/scheduling/employee-schedule";
import {
  isShiftFilled,
  positionAbbreviation,
  shortShiftRange,
} from "@/lib/scheduling/schedule-coverage";
import type { AddShiftPrefill } from "@/app/admin_recruiter/scheduling/ScheduleCoverageGrid";
import {
  positionBadgeTheme,
  workerAvatarColor,
  workerInitials,
} from "@/lib/scheduling/schedule-match";

const BRAND_SECONDARY = "var(--brand-secondary,#012352)";
const BRAND_PRIMARY = "var(--brand-primary,#BC8B41)";

type FacilityInfo = { id: string; name: string; clientId: string | null };
type ClientInfo = { id: string; name: string };

type TimelineBarItem = {
  shift: EmployeeScheduleShift;
  fromHours: number;
  toHours: number;
  carry: boolean;
  cont: boolean;
  lane: number;
};

type ScheduleDayTimelineProps = {
  activeDay: Date;
  layout: "coverage" | "workers";
  weekShifts: EmployeeScheduleShift[];
  dayScopedShifts: EmployeeScheduleShift[];
  employees: EmployeeScheduleEmployee[];
  facilities: FacilityInfo[];
  clients: ClientInfo[];
  offRecords: OffRecord[];
  gapsOnly: boolean;
  isSmb: boolean;
  siteLabel: string;
  dayNoteCountByDate?: Map<string, number>;
  onSelectDay: (day: Date) => void;
  onAddShift: (prefill: Partial<AddShiftPrefill> & { workerId?: string }) => void;
  onOpenShift: (shift: EmployeeScheduleShift, cellShifts: EmployeeScheduleShift[]) => void;
};

function formatHourAxisLabel(hour: number): string {
  if (hour === 0) return "12a";
  if (hour < 12) return `${hour}a`;
  if (hour === 12) return "12p";
  return `${hour - 12}p`;
}

function clockToHoursOfDay(clock: string): number {
  const parts = clock.trim().split(":");
  const h = Number(parts[0] ?? 0);
  const m = Number(parts[1] ?? 0);
  return h + m / 60;
}

function barClasses(shift: EmployeeScheduleShift): string {
  const status = effectiveShiftStatus(shift);
  if (status === "callout") {
    return "border border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B]";
  }
  if (!isShiftFilled(shift)) {
    if (status === "offered") {
      return "border border-[#93C5FD] bg-[#EFF6FF] text-[#1E40AF]";
    }
    return "border border-dashed border-[#EF4444] bg-white text-[#B91C1C]";
  }
  if (status === "unconfirmed") {
    return "border border-[#FDBA74] bg-[#FFFBEB] text-[#9A3412]";
  }
  return "border border-[#6EE7B7] bg-[#ECFDF5] text-[#065F46]";
}

function hourBucketClass(need: number, filled: number): string {
  if (!need) return "bg-white text-transparent";
  const ratio = filled / need;
  if (ratio >= 1) return "bg-[#ECFDF5] text-[#047857]";
  if (ratio >= 0.5) return "bg-[#FFF7ED] text-[#C2410C]";
  return "bg-[#FEF2F2] text-[#B91C1C]";
}

function packLanes(rawItems: Omit<TimelineBarItem, "lane">[]): {
  items: TimelineBarItem[];
  laneCount: number;
} {
  const sorted = rawItems
    .slice()
    .sort((a, b) => a.fromHours - b.fromHours || a.toHours - b.toHours || a.shift.id.localeCompare(b.shift.id));
  const laneEnds: number[] = [];
  const items: TimelineBarItem[] = [];
  for (const item of sorted) {
    let lane = laneEnds.findIndex((end) => end <= item.fromHours);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(0);
    }
    laneEnds[lane] = item.toHours;
    items.push({ ...item, lane });
  }
  return { items, laneCount: Math.max(1, laneEnds.length) };
}

export default function ScheduleDayTimeline({
  activeDay,
  layout,
  weekShifts,
  dayScopedShifts,
  employees,
  facilities,
  clients,
  offRecords,
  gapsOnly,
  isSmb,
  siteLabel,
  dayNoteCountByDate,
  onSelectDay,
  onAddShift,
  onOpenShift,
}: ScheduleDayTimelineProps) {
  const activeDayKey = easternDateString(startOfEasternDay(activeDay));
  const prevDayKey = easternDateString(addEasternDays(startOfEasternDay(activeDay), -1));
  const todayParts = getEasternParts(new Date());
  const todayKey = easternDateString(new Date());
  const nowHours = todayParts.hour + todayParts.minute / 60;
  const isTodayActive = activeDayKey === todayKey;

  const weekDays = useMemo(() => {
    const weekStart = startOfEasternWeek(startOfEasternDay(activeDay));
    return Array.from({ length: 7 }, (_, i) => addEasternDays(weekStart, i));
  }, [activeDay]);

  const employeeById = useMemo(
    () => new Map(employees.map((e) => [e.id, e])),
    [employees],
  );
  const clientById = useMemo(
    () => new Map(clients.map((c) => [c.id, c.name])),
    [clients],
  );
  const facilityById = useMemo(
    () => new Map(facilities.map((f) => [f.id, f])),
    [facilities],
  );

  // Open counts per weekday pill from enclosing week shifts
  const dayPillStats = useMemo(() => {
    const map = new Map<string, { need: number; open: number }>();
    for (const shift of weekShifts) {
      const dateKey = shift.workDate.slice(0, 10);
      const cur = map.get(dateKey) ?? { need: 0, open: 0 };
      cur.need += 1;
      if (!isShiftFilled(shift)) cur.open += 1;
      map.set(dateKey, cur);
    }
    return map;
  }, [weekShifts]);

  // All bar slices visible on activeDay (including overnight carry-ins from previous day)
  const timelineItems = useMemo<Omit<TimelineBarItem, "lane">[]>(() => {
    const list: Omit<TimelineBarItem, "lane">[] = [];
    for (const shift of dayScopedShifts) {
      const dateKey = shift.workDate.slice(0, 10);
      const startH = clockToHoursOfDay(shift.startTime);
      const endH = clockToHoursOfDay(shift.endTime);
      const overnight = endH <= startH;
      if (dateKey === activeDayKey) {
        list.push({
          shift,
          fromHours: startH,
          toHours: overnight ? 24 : endH,
          carry: false,
          cont: overnight,
        });
      } else if (dateKey === prevDayKey && overnight && endH > 0) {
        list.push({
          shift,
          fromHours: 0,
          toHours: endH,
          carry: true,
          cont: false,
        });
      }
    }
    return list;
  }, [dayScopedShifts, activeDayKey, prevDayKey]);

  const hourlyCoverage = useMemo(() => {
    return Array.from({ length: 24 }, (_, hour) => {
      let need = 0;
      let filled = 0;
      for (const item of timelineItems) {
        if (item.fromHours < hour + 1 && item.toHours > hour) {
          need += 1;
          if (isShiftFilled(item.shift)) filled += 1;
        }
      }
      return { hour, need, filled };
    });
  }, [timelineItems]);

  const coverageSections = useMemo(() => {
    if (layout !== "coverage") return [];
    const byLoc = new Map<
      string,
      {
        facilityId: string | null;
        locationName: string;
        clientName: string | null;
        rows: Map<
          string,
          {
            position: string;
            departmentId: string | null;
            department: string | null;
            raw: Omit<TimelineBarItem, "lane">[];
          }
        >;
      }
    >();

    for (const item of timelineItems) {
      const s = item.shift;
      const locKey = s.facilityId ?? "__none__";
      let loc = byLoc.get(locKey);
      if (!loc) {
        const fMeta = s.facilityId ? facilityById.get(s.facilityId) : undefined;
        const clientName = !isSmb && fMeta?.clientId ? clientById.get(fMeta.clientId) ?? null : null;
        loc = {
          facilityId: s.facilityId,
          locationName: s.facility || `No ${siteLabel.toLowerCase()}`,
          clientName,
          rows: new Map(),
        };
        byLoc.set(locKey, loc);
      }
      const rowKey = `${s.departmentId ?? ""}|${s.title.trim().toLowerCase()}`;
      let row = loc.rows.get(rowKey);
      if (!row) {
        row = {
          position: s.title,
          departmentId: s.departmentId,
          department: s.department,
          raw: [],
        };
        loc.rows.set(rowKey, row);
      }
      row.raw.push(item);
    }

    return [...byLoc.values()]
      .map((loc) => {
        const rows = [...loc.rows.values()]
          .filter((r) => !gapsOnly || r.raw.some((i) => !isShiftFilled(i.shift)))
          .map((r) => {
            const packed = packLanes(r.raw);
            const filled = r.raw.filter((i) => isShiftFilled(i.shift)).length;
            return {
              ...r,
              items: packed.items,
              laneCount: packed.laneCount,
              filled,
              need: r.raw.length,
            };
          })
          .sort((a, b) => a.position.localeCompare(b.position));
        return { ...loc, rows };
      })
      .filter((loc) => loc.rows.length > 0)
      .sort((a, b) => a.locationName.localeCompare(b.locationName));
  }, [layout, timelineItems, facilityById, clientById, isSmb, siteLabel, gapsOnly]);

  const weeklyHoursByWorker = useMemo(() => {
    const map = new Map<string, number>();
    for (const shift of weekShifts) {
      if (!isShiftFilled(shift)) continue;
      const interval = shiftIntervalMinutes({
        workDate: shift.workDate.slice(0, 10),
        startTime: shift.startTime,
        endTime: shift.endTime,
      });
      if (!interval) continue;
      const breakMins =
        typeof shift.unpaidBreakMinutes === "number" && Number.isFinite(shift.unpaidBreakMinutes)
          ? Math.max(0, shift.unpaidBreakMinutes)
          : 0;
      map.set(
        shift.workerId,
        (map.get(shift.workerId) ?? 0) + Math.max(0, interval.end - interval.start - breakMins),
      );
    }
    return map;
  }, [weekShifts]);

  const workerRows = useMemo(() => {
    if (layout !== "workers") return [];
    return employees.map((emp) => {
      const empItems = timelineItems.filter((item) => item.shift.workerId === emp.id);
      const packed = packLanes(empItems);
      const empIds = new Set([emp.id, emp.profileId].filter(Boolean));
      const offHit = offRecords.find(
        (rec) =>
          empIds.has(rec.workerId) &&
          activeDayKey >= rec.startDate.slice(0, 10) &&
          activeDayKey <= rec.endDate.slice(0, 10),
      );
      return {
        employee: emp,
        items: packed.items,
        laneCount: packed.laneCount,
        weeklyHours: Math.round(((weeklyHoursByWorker.get(emp.id) ?? 0) / 60) * 10) / 10,
        offHit,
      };
    });
  }, [layout, employees, timelineItems, offRecords, activeDayKey, weeklyHoursByWorker]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      {/* Top Day Switcher Bar + Legend */}
      <div className="flex shrink-0 flex-wrap items-center gap-2.5 border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Days of week">
          {weekDays.map((day) => {
            const key = easternDateString(day);
            const active = key === activeDayKey;
            const stats = dayPillStats.get(key) ?? { need: 0, open: 0 };
            const hasNote = (dayNoteCountByDate?.get(key) ?? 0) > 0;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectDay(day)}
                style={
                  active
                    ? { backgroundColor: BRAND_SECONDARY, borderColor: BRAND_SECONDARY }
                    : undefined
                }
                className={`relative flex min-w-[58px] cursor-pointer flex-col items-center rounded-[10px] border px-2.5 py-1.5 transition ${
                  active
                    ? "text-white shadow-xs"
                    : "border-[#E2E8F0] bg-white text-[#0F172A] hover:border-[color:var(--brand-primary,#BC8B41)]"
                }`}
              >
                <span className={`text-[10px] font-semibold uppercase tracking-wide ${active ? "text-white/75" : "text-[#64748B]"}`}>
                  {formatEastern(day, { weekday: "short" })}
                </span>
                <span className="flex items-center gap-1 text-sm font-bold leading-tight">
                  {formatEastern(day, { day: "numeric" })}
                  {hasNote ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" title="Has day note" />
                  ) : null}
                </span>
                <span
                  className="mt-0.5 text-[10px] font-semibold"
                  style={{
                    color: active
                      ? stats.open > 0
                        ? "#FCA5A5"
                        : "#6EE7B7"
                      : stats.open > 0
                        ? "#B91C1C"
                        : "#047857",
                  }}
                >
                  {stats.need === 0 ? "no shifts" : stats.open > 0 ? `${stats.open} open` : "covered"}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => onAddShift({ date: activeDayKey, facilityId: null, departmentId: null, title: "" })}
          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[8px] border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0F172A] transition hover:bg-[#F1F5F9]"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden />
          Add shift
        </button>

        <div className="ml-auto flex flex-wrap items-center gap-3 text-[11px] font-medium text-[#475569]">
          <span className="inline-flex items-center gap-1.5">
            <i className="h-2.5 w-2.5 rounded-xs bg-[#6EE7B7]" aria-hidden />
            Confirmed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="h-2.5 w-2.5 rounded-xs bg-[#FDBA74]" aria-hidden />
            Unconfirmed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="h-2.5 w-2.5 rounded-xs bg-[#93C5FD]" aria-hidden />
            Offered
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="h-2.5 w-2.5 rounded-xs bg-[#FCA5A5]" aria-hidden />
            Call-out
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="h-2.5 w-2.5 rounded-xs border border-dashed border-[#EF4444] bg-white" aria-hidden />
            Open
          </span>
        </div>
      </div>

      {/* 24-Hour Timeline Grid */}
      <div className="schedule-calendar-scroll min-h-0 flex-1 overflow-auto">
        <div className="min-w-[1140px]">
          {/* Sticky Column Header */}
          <div className="sticky top-0 z-20 grid grid-cols-[260px_1fr] border-b border-[#E2E8F0] bg-[#F8FAFC]">
            <div className="sticky left-0 z-30 flex items-end border-r border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.6px] text-[#64748B]">
              {layout === "workers" ? "Worker" : `${siteLabel} · Position`}
            </div>
            <div>
              <div className="grid grid-cols-24 border-b border-[#E2E8F0]">
                {hourlyCoverage.map(({ hour }) => (
                  <div
                    key={hour}
                    className="border-l border-[#E2E8F0] py-1.5 text-center text-[10.5px] font-semibold text-[#64748B] first:border-l-0"
                  >
                    {formatHourAxisLabel(hour)}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-24">
                {hourlyCoverage.map(({ hour, need, filled }) => (
                  <div
                    key={hour}
                    title={need ? `${filled} of ${need} covered at ${formatHourAxisLabel(hour)}` : undefined}
                    className={`border-l border-[#F1F5F9] py-1 text-center text-[10px] font-bold first:border-l-0 ${hourBucketClass(need, filled)}`}
                  >
                    {need ? `${filled}/${need}` : "·"}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Rows */}
          {layout === "coverage" ? (
            coverageSections.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-[#64748B]">
                <p>No shifts match these filters on {formatEastern(activeDay, { weekday: "short", month: "short", day: "numeric" })}.</p>
                <button
                  type="button"
                  onClick={() => onAddShift({ date: activeDayKey, facilityId: null, departmentId: null, title: "" })}
                  style={{ color: BRAND_PRIMARY }}
                  className="mt-2 cursor-pointer text-xs font-semibold hover:underline"
                >
                  + Add shift for this day
                </button>
              </div>
            ) : (
              coverageSections.map((section) => (
                <div key={section.locationName + (section.facilityId ?? "")}>
                  <div className="flex items-center gap-2 border-b border-[#E2E8F0] bg-[#F8FAFC]/70 px-4 py-2">
                    <h3 className="text-xs font-bold text-[#0F172A]">{section.locationName}</h3>
                    {section.clientName ? (
                      <span className="text-xs font-medium text-[#64748B]">{section.clientName}</span>
                    ) : null}
                  </div>
                  {section.rows.map((row) => {
                    const abbr = positionAbbreviation(row.position);
                    const badge = positionBadgeTheme(abbr);
                    const rowHeight = Math.max(38, row.laneCount * 28 + 10);
                    const rowShifts = row.items.map((item) => item.shift);
                    return (
                      <div
                        key={`${section.facilityId ?? ""}|${row.departmentId ?? ""}|${row.position}`}
                        className="grid grid-cols-[260px_1fr] border-b border-[#F1F5F9]"
                      >
                        <div
                          className="sticky left-0 z-10 flex items-center gap-2 border-r border-[#E2E8F0] bg-white px-4 py-1.5"
                          style={{ minHeight: `${rowHeight}px` }}
                        >
                          <span
                            className="shrink-0 rounded-[5px] px-1.5 py-0.5 text-[10px] font-bold"
                            style={{ backgroundColor: badge.bg, color: badge.text }}
                          >
                            {abbr}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-semibold text-[#0F172A]">
                              {row.position}
                            </div>
                            {row.department ? (
                              <div className="truncate text-[10.5px] text-[#64748B]">{row.department}</div>
                            ) : null}
                          </div>
                          <span className="shrink-0 text-[11.5px] font-semibold text-[#64748B]">
                            {row.filled}/{row.need}
                          </span>
                        </div>

                        <div
                          className="relative cursor-pointer bg-white hover:bg-[#FAFBFD]"
                          style={{ height: `${rowHeight}px` }}
                          onClick={() =>
                            onAddShift({
                              date: activeDayKey,
                              facilityId: section.facilityId,
                              departmentId: row.departmentId,
                              title: row.position,
                            })
                          }
                        >
                          {/* Hour grid background lines */}
                          <div className="pointer-events-none absolute inset-0 grid grid-cols-24">
                            {Array.from({ length: 24 }, (_, hour) => (
                              <div key={hour} className="border-l border-[#F1F5F9] first:border-l-0" />
                            ))}
                          </div>

                          {isTodayActive ? (
                            <div
                              aria-hidden
                              className="pointer-events-none absolute bottom-0 top-0 z-10 w-0.5 bg-[#EF4444]/60"
                              style={{ left: `${(nowHours / 24) * 100}%` }}
                            />
                          ) : null}

                          {row.items.map((item) => {
                            const shift = item.shift;
                            const leftPct = (item.fromHours / 24) * 100;
                            const widthPct = Math.max(2, ((item.toHours - item.fromHours) / 24) * 100);
                            const worker = isShiftFilled(shift) ? employeeById.get(shift.workerId) : null;
                            const status = effectiveShiftStatus(shift);
                            const barText = worker
                              ? worker.name
                              : status === "callout"
                                ? `Call-out ${abbr}`
                                : `Open ${abbr}`;
                            return (
                              <button
                                key={`${shift.id}-${item.carry ? "c" : "m"}`}
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onOpenShift(shift, rowShifts);
                                }}
                                title={`${barText} · ${shortShiftRange(shift.startTime, shift.endTime)} · ${shift.title}`}
                                style={{
                                  left: `${leftPct}%`,
                                  width: `calc(${widthPct}% - 2px)`,
                                  top: `${5 + item.lane * 28}px`,
                                }}
                                className={`absolute z-10 flex h-[24px] cursor-pointer items-center gap-1.5 overflow-hidden rounded-[6px] px-2 text-left text-[11px] font-semibold shadow-2xs transition hover:brightness-95 ${barClasses(shift)}`}
                              >
                                {item.carry ? <span className="shrink-0 text-[10px]">◂</span> : null}
                                {worker ? (
                                  <span
                                    className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[8.5px] font-bold text-white"
                                    style={{ backgroundColor: workerAvatarColor(worker.id) }}
                                  >
                                    {workerInitials(worker.name)}
                                  </span>
                                ) : null}
                                <span className="truncate">{barText}</span>
                                <span className="shrink-0 text-[10px] opacity-75">
                                  {shortShiftRange(shift.startTime, shift.endTime)}
                                </span>
                                {item.cont ? <span className="shrink-0 text-[10px]">▸</span> : null}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))
            )
          ) : workerRows.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-[#64748B]">
              No workers match these filters.
            </div>
          ) : (
            workerRows.map(({ employee, items, laneCount, weeklyHours, offHit }) => {
              const rowHeight = Math.max(38, laneCount * 28 + 10);
              const empShifts = items.map((item) => item.shift);
              return (
                <div key={employee.id} className="grid grid-cols-[260px_1fr] border-b border-[#F1F5F9]">
                  <div
                    className="sticky left-0 z-10 flex items-center gap-2 border-r border-[#E2E8F0] bg-white px-4 py-1.5"
                    style={{ minHeight: `${rowHeight}px` }}
                  >
                    <span
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
                      style={{ backgroundColor: workerAvatarColor(employee.id) }}
                    >
                      {workerInitials(employee.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-[#0F172A]">{employee.name}</div>
                      <div className="truncate text-[10.5px] text-[#64748B]">{employee.jobRole}</div>
                    </div>
                    <span className="shrink-0 text-[11px] font-medium text-[#64748B]">
                      {weeklyHours}h wk
                    </span>
                  </div>

                  <div
                    className="relative cursor-pointer bg-white hover:bg-[#FAFBFD]"
                    style={{ height: `${rowHeight}px` }}
                    onClick={() =>
                      onAddShift({ date: activeDayKey, workerId: employee.id, facilityId: null, departmentId: null, title: employee.jobRole })
                    }
                  >
                    <div className="pointer-events-none absolute inset-0 grid grid-cols-24">
                      {Array.from({ length: 24 }, (_, hour) => (
                        <div key={hour} className="border-l border-[#F1F5F9] first:border-l-0" />
                      ))}
                    </div>
                    {offHit ? (() => {
                      const partial = offHit.allDay === false && offHit.startTime && offHit.endTime;
                      const offFrom = partial ? clockToHoursOfDay(offHit.startTime!) : 0;
                      const offTo = partial ? Math.max(offFrom + 0.5, clockToHoursOfDay(offHit.endTime!)) : 24;
                      const leftPct = (offFrom / 24) * 100;
                      const widthPct = Math.max(4, ((Math.min(24, offTo) - offFrom) / 24) * 100);
                      const label = `${offHit.offType || "Time off"}${partial ? ` ${shortShiftRange(offHit.startTime!, offHit.endTime!)}` : ""}`;
                      return (
                        <div
                          style={{ left: `${leftPct}%`, width: `calc(${widthPct}% - 4px)` }}
                          title={label}
                          className="pointer-events-none absolute bottom-1 top-1 flex items-center truncate rounded-[6px] bg-[repeating-linear-gradient(-45deg,#F1F5F9,#F1F5F9_6px,#E2E8F0_6px,#E2E8F0_12px)] px-2.5 text-[11px] font-semibold text-[#64748B]"
                        >
                          {label}
                        </div>
                      );
                    })() : null}
                    {isTodayActive ? (
                      <div
                        aria-hidden
                        className="pointer-events-none absolute bottom-0 top-0 z-10 w-0.5 bg-[#EF4444]/60"
                        style={{ left: `${(nowHours / 24) * 100}%` }}
                      />
                    ) : null}
                    {items.map((item) => {
                      const shift = item.shift;
                      const leftPct = (item.fromHours / 24) * 100;
                      const widthPct = Math.max(2, ((item.toHours - item.fromHours) / 24) * 100);
                      return (
                        <button
                          key={`${shift.id}-${item.carry ? "c" : "m"}`}
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            onOpenShift(shift, empShifts);
                          }}
                          style={{
                            left: `${leftPct}%`,
                            width: `calc(${widthPct}% - 2px)`,
                            top: `${5 + item.lane * 28}px`,
                          }}
                          className={`absolute z-10 flex h-[24px] cursor-pointer items-center gap-1.5 overflow-hidden rounded-[6px] px-2 text-left text-[11px] font-semibold shadow-2xs transition hover:brightness-95 ${barClasses(shift)}`}
                        >
                          {item.carry ? <span className="shrink-0 text-[10px]">◂</span> : null}
                          <span className="truncate">
                            {shift.title} · {shift.facility || "Unassigned"}
                          </span>
                          <span className="shrink-0 text-[10px] opacity-75">
                            {shortShiftRange(shift.startTime, shift.endTime)}
                          </span>
                          {item.cont ? <span className="shrink-0 text-[10px]">▸</span> : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
