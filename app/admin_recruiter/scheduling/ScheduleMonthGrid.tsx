"use client";

import { Plus } from "lucide-react";
import { addEasternDays, easternDateString, formatEastern, startOfEasternWeek } from "@/lib/datetime/eastern";
import type { EmployeeScheduleShift } from "@/lib/scheduling/employee-schedule";
import { coverageStats } from "@/lib/scheduling/schedule-coverage";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function monthLevel(need: number, filled: number): "g" | "a" | "r" | "z" {
  if (!need) return "z";
  const pct = filled / need;
  if (pct >= 1) return "g";
  if (pct >= 0.8) return "a";
  return "r";
}

const TILE: Record<"g" | "a" | "r" | "z", { bg: string; border: string; pct: string; bar: string }> = {
  g: { bg: "#ECFDF5", border: "#A7F3D0", pct: "#047857", bar: "#10B981" },
  a: { bg: "#FFF7ED", border: "#FED7AA", pct: "#C2410C", bar: "#F97316" },
  r: { bg: "#FEF2F2", border: "#FECACA", pct: "#B91C1C", bar: "#EF4444" },
  z: { bg: "#FAFBFD", border: "#E2E8F0", pct: "#64748B", bar: "#CBD5E1" },
};

type ScheduleMonthGridProps = {
  monthStart: Date;
  monthEnd: Date;
  shifts: EmployeeScheduleShift[];
  workersView?: boolean;
  onOpenDay: (day: Date) => void;
  onAddShift: (dateKey: string) => void;
};

export default function ScheduleMonthGrid({
  monthStart,
  monthEnd,
  shifts,
  workersView = false,
  onOpenDay,
  onAddShift,
}: ScheduleMonthGridProps) {
  const todayKey = easternDateString(new Date());
  const monthStartKey = easternDateString(monthStart);
  const monthEndKey = easternDateString(monthEnd);
  const gridStart = startOfEasternWeek(monthStart);
  const gridEnd = addEasternDays(startOfEasternWeek(monthEnd), 6);
  const days: Date[] = [];
  for (let cursor = gridStart; easternDateString(cursor) <= easternDateString(gridEnd); cursor = addEasternDays(cursor, 1)) {
    days.push(cursor);
  }

  const byDay = new Map<string, EmployeeScheduleShift[]>();
  for (const shift of shifts) {
    const key = shift.workDate.slice(0, 10);
    byDay.set(key, [...(byDay.get(key) ?? []), shift]);
  }

  return (
    <div className="overflow-x-auto px-3 pb-4 pt-3 sm:px-4">
      <div className="grid min-w-[1000px] grid-cols-7 gap-2">
        {WEEKDAYS.map((day) => (
          <div key={day} className="px-1 text-[11px] font-bold uppercase tracking-[0.6px] text-[#64748B]">
            {day}
          </div>
        ))}
        {days.map((day) => {
          const key = easternDateString(day);
          const inMonth = key >= monthStartKey && key <= monthEndKey;
          if (!inMonth) {
            return (
              <div key={key} className="flex h-24 items-start rounded-[12px] border border-dashed border-[#E2E8F0] px-2.5 py-2 opacity-55">
                <span className="text-xs font-bold text-[#64748B]">{formatEastern(day, { day: "numeric" })}</span>
              </div>
            );
          }
          const dayShifts = byDay.get(key) ?? [];
          const stats = coverageStats(dayShifts);
          const level = monthLevel(stats.need, stats.filled);
          const theme = TILE[level];
          const workers = new Set(dayShifts.filter((shift) => shift.workerId).map((shift) => shift.workerId)).size;
          const isToday = key === todayKey;
          const isPast = key < todayKey;
          return (
            <div
              key={key}
              className={`group relative flex h-24 cursor-pointer flex-col gap-0.5 rounded-[12px] border px-2.5 py-2 transition hover:border-[color:var(--brand-primary,#BC8B41)] hover:shadow-[0_4px_14px_rgba(15,23,42,0.18)] ${isPast ? "opacity-80" : ""}`}
              style={{
                backgroundColor: theme.bg,
                borderColor: theme.border,
                boxShadow: isToday ? "0 0 0 2px var(--brand-secondary,#012352)" : undefined,
              }}
            >
              <div className="flex items-center">
                <button
                  type="button"
                  aria-label={`Open ${formatEastern(day, { weekday: "long", month: "long", day: "numeric" })}`}
                  onClick={() => onOpenDay(day)}
                  className={`cursor-pointer text-xs font-bold ${isToday ? "rounded-[10px] bg-[color:var(--brand-secondary,#012352)] px-1.5 text-white" : "text-[#0F172A]"}`}
                >
                  {formatEastern(day, { day: "numeric" })}
                  {formatEastern(day, { day: "numeric" }) === "1" ? ` ${formatEastern(day, { month: "short" })}` : ""}
                </button>
                <button
                  type="button"
                  aria-label={`Add shift on ${formatEastern(day, { weekday: "long", month: "long", day: "numeric" })}`}
                  onClick={() => onAddShift(key)}
                  className="ml-auto hidden h-5 w-5 cursor-pointer items-center justify-center rounded-full text-[#64748B] hover:bg-white group-hover:inline-flex"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
              <button type="button" onClick={() => onOpenDay(day)} className="flex min-h-0 flex-1 cursor-pointer flex-col gap-0.5 text-left">
                {stats.need ? (
                  <>
                    <span className="text-[20px] font-extrabold leading-none" style={{ color: theme.pct }}>
                      {stats.pct}%
                    </span>
                    <span className="h-[5px] overflow-hidden rounded-[3px] bg-[rgba(15,23,42,0.1)]">
                      <i className="block h-full" style={{ width: `${stats.pct}%`, backgroundColor: theme.bar }} />
                    </span>
                    <span className="text-[11px] text-[#64748B]">
                      {stats.open ? (
                        <>
                          <b className="text-xs" style={{ color: theme.pct }}>
                            {stats.open}
                          </b>{" "}
                          open
                        </>
                      ) : (
                        "Fully covered"
                      )}
                    </span>
                    {workersView ? (
                      <span className="text-[10.5px] text-[#64748B]">
                        {workers} worker{workers === 1 ? "" : "s"} working
                      </span>
                    ) : null}
                  </>
                ) : (
                  <span className="text-[11px] text-[#94A3B8]">No shifts</span>
                )}
              </button>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-4 px-1 pt-3 text-[11.5px] text-[#64748B]">
        <span className="inline-flex items-center gap-1.5">
          <i className="h-2 w-2 rounded-full bg-[#10B981]" /> Fully covered
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="h-2 w-2 rounded-full bg-[#F97316]" /> 80–99% filled
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="h-2 w-2 rounded-full bg-[#EF4444]" /> Under 80%
        </span>
      </div>
    </div>
  );
}
