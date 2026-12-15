"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { ChevronDown, MapPin, Phone, Plus, X } from "lucide-react";
import { easternDateString, formatEastern } from "@/lib/datetime/eastern";
import type { EmployeeScheduleEmployee, EmployeeScheduleShift } from "@/lib/scheduling/employee-schedule";
import {
  coverageLevel,
  coverageStats,
  filterCoverageGaps,
  isShiftFilled,
  NO_LOCATION_ID,
  shortShiftRange,
  type CoverageGroup,
  type CoverageLevel,
  type CoverageRow,
} from "@/lib/scheduling/schedule-coverage";

/**
 * Coverage grid (reference: docs/html-reference-ui-docs → Schedule, Week). Rows are
 * Client → Location → Department → Position; each day cell shows filled/needed, who is working
 * and open slots. Status colours are semantic (green / amber / red); structure uses the tenant
 * brand (`--brand-secondary` for bands and today, `--brand-primary` for actions and focus).
 */

const BRAND_SECONDARY = "var(--brand-secondary,#012352)";
const BRAND_PRIMARY = "var(--brand-primary,#BC8B41)";

const LEVEL_EDGE: Record<CoverageLevel, string> = {
  full: "#10B981",
  partial: "#F59E0B",
  gap: "#EF4444",
  empty: "#CBD5E1",
};

const LEVEL_TEXT: Record<CoverageLevel, string> = {
  full: "#047857",
  partial: "#B45309",
  gap: "#B91C1C",
  empty: "#64748B",
};

const HEADER_BAR: Record<CoverageLevel, { bg: string; text: string; edge: string }> = {
  full: { bg: "#ECFDF5", text: "#047857", edge: "#047857" },
  partial: { bg: "#FFF7ED", text: "#C2410C", edge: "#F97316" },
  gap: { bg: "#FEF2F2", text: "#B91C1C", edge: "#EF4444" },
  empty: { bg: "#F1F5F9", text: "#64748B", edge: "#CBD5E1" },
};

const BADGE_PALETTE = [
  { bg: "#EFF6FF", text: "#1D4ED8" },
  { bg: "#F5F3FF", text: "#7E22CE" },
  { bg: "#FFF7ED", text: "#C2410C" },
  { bg: "#F0FDFA", text: "#0F766E" },
  { bg: "#FFF1F2", text: "#BE123C" },
  { bg: "#FEFCE8", text: "#A16207" },
];

function badgeTheme(abbreviation: string) {
  let hash = 0;
  for (const char of abbreviation) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return BADGE_PALETTE[hash % BADGE_PALETTE.length];
}

function pctColor(pct: number): string {
  return pct >= 95 ? "#10B981" : pct >= 60 ? "#F97316" : "#EF4444";
}

function pctBadge(pct: number): { bg: string; text: string } {
  return pct >= 95 ? { bg: "#ECFDF5", text: "#047857" } : pct >= 75 ? { bg: "#FFF7ED", text: "#C2410C" } : { bg: "#FEF2F2", text: "#B91C1C" };
}

export type CoverageCellTarget = {
  row: CoverageRow;
  dateKey: string;
  shifts: EmployeeScheduleShift[];
};

export type AddShiftPrefill = {
  date: string;
  facilityId: string | null;
  departmentId: string | null;
  title: string;
};

type ScheduleCoverageGridProps = {
  days: Date[];
  groups: CoverageGroup[];
  employees: EmployeeScheduleEmployee[];
  gapsOnly: boolean;
  siteLabel: string;
  isSmb: boolean;
  onOpenShift: (shift: EmployeeScheduleShift) => void;
  onAddShift: (prefill: AddShiftPrefill) => void;
  onClearFilters?: () => void;
  hasActiveFilters?: boolean;
};

export default function ScheduleCoverageGrid({
  days,
  groups,
  employees,
  gapsOnly,
  siteLabel,
  isSmb,
  onOpenShift,
  onAddShift,
  onClearFilters,
  hasActiveFilters = false,
}: ScheduleCoverageGridProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [openCell, setOpenCell] = useState<CoverageCellTarget | null>(null);

  const compact = days.length > 7;
  const todayKey = easternDateString(new Date());
  const dayKeys = useMemo(() => days.map((day) => easternDateString(day)), [days]);
  const firstNameById = useMemo(
    () => new Map(employees.map((employee) => [employee.id, employee.name.trim().split(/\s+/)[0] || employee.name])),
    [employees]
  );
  const visibleGroups = useMemo(() => (gapsOnly ? filterCoverageGaps(groups) : groups), [groups, gapsOnly]);

  const dayStats = useMemo(() => {
    const byDay = new Map<string, EmployeeScheduleShift[]>();
    for (const group of groups)
      for (const location of group.locations)
        for (const department of location.departments)
          for (const row of department.rows)
            for (const [dateKey, cell] of row.cells) byDay.set(dateKey, [...(byDay.get(dateKey) ?? []), ...cell]);
    return dayKeys.map((key) => coverageStats(byDay.get(key) ?? []));
  }, [groups, dayKeys]);

  useEffect(() => {
    if (!openCell) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenCell(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [openCell]);

  const gridStyle: CSSProperties = {
    gridTemplateColumns: `${compact ? 176 : 200}px repeat(${days.length}, minmax(${compact ? 56 : 124}px, 1fr))`,
    minWidth: compact ? Math.max(1100, 176 + days.length * 60) : days.length === 1 ? 520 : 1090,
  };

  const toggle = (key: string) => setCollapsed((current) => ({ ...current, [key]: !current[key] }));

  const handleCellClick = (row: CoverageRow, dateKey: string) => {
    const shifts = row.cells.get(dateKey) ?? [];
    if (shifts.length === 0) {
      onAddShift({ date: dateKey, facilityId: row.facilityId, departmentId: row.departmentId, title: row.position });
      return;
    }
    if (shifts.length === 1) {
      onOpenShift(shifts[0]);
      return;
    }
    setOpenCell({ row, dateKey, shifts });
  };

  const cornerLabel = isSmb ? `${siteLabel} · Department · Position` : `Client · ${siteLabel} · Position`;

  return (
    <div className="relative">
      <div className="grid" style={gridStyle} role="grid" aria-label="Schedule coverage">
        {/* Day header (sticky) */}
        <div
          role="columnheader"
          className="sticky top-0 z-20 flex items-end bg-[#F8FAFC] px-2 pb-2 pt-3 text-[11px] font-semibold uppercase leading-4 tracking-[0.6px] text-[#64748B]"
        >
          {cornerLabel}
        </div>
        {days.map((day, index) => {
          const key = dayKeys[index];
          const isToday = key === todayKey;
          return (
            <div
              key={key}
              role="columnheader"
              aria-label={formatEastern(day, { weekday: "long", month: "long", day: "numeric" })}
              className="sticky top-0 z-20 border-b border-[#E2E8F0] bg-[#F8FAFC] px-1 pb-1.5 pt-3 text-center"
            >
              <div className="text-[11px] font-semibold uppercase tracking-[0.6px] text-[#64748B]">
                {formatEastern(day, { weekday: compact ? "narrow" : "short" })}
              </div>
              <div
                className={`mx-auto mt-0.5 inline-block min-w-8 rounded-full px-1.5 font-bold leading-7 ${compact ? "text-sm" : "text-lg"} ${isToday ? "text-white" : "text-[#0F172A]"}`}
                style={isToday ? { backgroundColor: BRAND_SECONDARY } : undefined}
              >
                {formatEastern(day, { day: "numeric" })}
              </div>
            </div>
          );
        })}

        {/* Coverage summary row */}
        <div className="sticky top-[65px] z-10 flex items-center bg-[#F8FAFC] px-2 pb-2 pt-1.5 text-[11px] font-semibold text-[#64748B]">
          Coverage
        </div>
        {dayStats.map((stats, index) => {
          const level = coverageLevel(stats.need, stats.filled);
          const theme = HEADER_BAR[level];
          return (
            <div key={dayKeys[index]} className="sticky top-[65px] z-10 bg-[#F8FAFC] px-1.5 pb-2 pt-1.5">
              <div
                className="flex h-[30px] flex-col justify-center rounded-[7px] px-2 text-[11px] font-bold leading-tight"
                style={{ backgroundColor: theme.bg, color: theme.text, boxShadow: `inset 0 -3px 0 ${theme.edge}` }}
                title={stats.need ? `${stats.filled} of ${stats.need} shifts filled` : "No shifts"}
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

        {visibleGroups.length === 0 ? (
          <div className="col-span-full flex flex-col items-center gap-3 rounded-[10px] border border-dashed border-[#E2E8F0] bg-white px-4 py-12 text-center text-sm text-[#64748B]">
            {gapsOnly ? "Every shift in this range is covered." : "No shifts scheduled for this date range."}
            {hasActiveFilters && onClearFilters ? (
              <button
                type="button"
                onClick={onClearFilters}
                className="h-8 cursor-pointer rounded-[8px] border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
              >
                Clear filters
              </button>
            ) : null}
          </div>
        ) : null}

        {visibleGroups.map((group) => {
          const groupKey = `c:${group.client?.id ?? "all"}`;
          const groupCollapsed = Boolean(group.client && collapsed[groupKey]);
          return (
            <GroupBlock key={groupKey}>
              {group.client ? (
                <BandButton
                  level="client"
                  collapsed={groupCollapsed}
                  showPin={false}
                  onToggle={() => toggle(groupKey)}
                  title={group.client.name}
                  subtitle={`Client · ${group.locations.length} ${group.locations.length === 1 ? siteLabel.toLowerCase() : `${siteLabel.toLowerCase()}s`}`}
                  filled={group.stats.filled}
                  need={group.stats.need}
                  pct={group.stats.pct}
                />
              ) : null}
              {groupCollapsed
                ? null
                : group.locations.map((location) => {
                    const locationKey = `l:${location.id}`;
                    const locationCollapsed = Boolean(collapsed[locationKey]);
                    const namedDepartments = location.departments.filter((department) => department.name).length;
                    return (
                      <GroupBlock key={locationKey}>
                        <BandButton
                          level={group.client ? "location" : "client"}
                          collapsed={locationCollapsed}
                          onToggle={() => toggle(locationKey)}
                          title={location.name}
                          showPin={location.id !== NO_LOCATION_ID}
                          subtitle={!group.client && namedDepartments ? `${namedDepartments} department${namedDepartments === 1 ? "" : "s"}` : undefined}
                          filled={location.stats.filled}
                          need={location.stats.need}
                          pct={location.stats.pct}
                        />
                        {locationCollapsed
                          ? null
                          : location.departments.map((department) => (
                              <GroupBlock key={`${locationKey}|${department.id ?? ""}`}>
                                {department.name ? (
                                  <div className="col-span-full flex items-center gap-2.5 border-t border-[#E2E8F0] bg-[#F1F5F9] px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.6px]" style={{ color: BRAND_SECONDARY }}>
                                    <span>{department.name}</span>
                                    <span className="font-medium normal-case tracking-normal text-[#64748B]">
                                      {department.stats.filled}/{department.stats.need} filled
                                    </span>
                                  </div>
                                ) : null}
                                {department.rows.map((row) => (
                                  <RowCells
                                    key={row.key}
                                    row={row}
                                    dayKeys={dayKeys}
                                    days={days}
                                    compact={compact}
                                    firstNameById={firstNameById}
                                    onCellClick={handleCellClick}
                                  />
                                ))}
                              </GroupBlock>
                            ))}
                      </GroupBlock>
                    );
                  })}
            </GroupBlock>
          );
        })}
      </div>

      {openCell ? (
        <CellDialog
          target={openCell}
          firstNameById={firstNameById}
          onClose={() => setOpenCell(null)}
          onOpenShift={(shift) => {
            setOpenCell(null);
            onOpenShift(shift);
          }}
          onAddShift={() => {
            const { row, dateKey } = openCell;
            setOpenCell(null);
            onAddShift({ date: dateKey, facilityId: row.facilityId, departmentId: row.departmentId, title: row.position });
          }}
        />
      ) : null}
    </div>
  );
}

/** Children of a CSS grid fragment; `display: contents` keeps them in the parent grid. */
function GroupBlock({ children }: { children: React.ReactNode }) {
  return <div className="contents">{children}</div>;
}

function BandButton({
  level,
  collapsed,
  onToggle,
  title,
  subtitle,
  filled,
  need,
  pct,
  showPin = true,
}: {
  level: "client" | "location";
  collapsed: boolean;
  onToggle: () => void;
  title: string;
  subtitle?: string;
  filled: number;
  need: number;
  pct: number;
  showPin?: boolean;
}) {
  const isBand = level === "client";
  const badge = pctBadge(pct);
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      className={`col-span-full flex cursor-pointer items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--brand-primary,#BC8B41)] ${
        isBand ? "my-1.5 rounded-[10px] px-3 py-2.5 text-white" : "px-1.5 pb-1.5 pt-3 text-[#0F172A]"
      }`}
      style={isBand ? { backgroundColor: BRAND_SECONDARY } : undefined}
    >
      <ChevronDown
        className={`h-4 w-4 shrink-0 transition-transform ${collapsed ? "-rotate-90" : ""} ${isBand ? "text-white/70" : "text-[#64748B]"}`}
        aria-hidden
      />
      {showPin ? (
        <MapPin className={`h-3.5 w-3.5 shrink-0 ${isBand ? "text-white/80" : "text-[#0F172A]"}`} aria-hidden />
      ) : null}
      <span className={`truncate font-semibold ${isBand ? "text-[14.5px]" : "text-sm"}`}>{title}</span>
      {subtitle ? <span className={`truncate text-xs ${isBand ? "text-white/70" : "text-[#64748B]"}`}>{subtitle}</span> : null}
      <span className={`ml-auto flex shrink-0 items-center gap-2 text-xs ${isBand ? "text-white/85" : "text-[#64748B]"}`}>
        {filled}/{need} filled
        <span
          className="rounded-[6px] px-1.5 py-0.5 text-[11px] font-semibold"
          style={isBand ? { backgroundColor: "rgba(255,255,255,0.92)", color: badge.text } : { backgroundColor: badge.bg, color: badge.text }}
        >
          {pct}%
        </span>
      </span>
    </button>
  );
}

function RowCells({
  row,
  days,
  dayKeys,
  compact,
  firstNameById,
  onCellClick,
}: {
  row: CoverageRow;
  days: Date[];
  dayKeys: string[];
  compact: boolean;
  firstNameById: Map<string, string>;
  onCellClick: (row: CoverageRow, dateKey: string) => void;
}) {
  const badge = badgeTheme(row.abbreviation);
  return (
    <>
      <div role="rowheader" className="flex min-w-0 flex-col justify-center gap-1 border-l border-t border-[#E2E8F0] border-t-[#F1F5F9] bg-white py-2 pl-3 pr-2">
        <div className="flex min-w-0 items-center gap-2 font-semibold text-[#0F172A]">
          <span className="shrink-0 rounded-[5px] px-1.5 py-0.5 text-[10px] font-bold leading-4" style={{ backgroundColor: badge.bg, color: badge.text }}>
            {row.abbreviation}
          </span>
          <span className="truncate text-[13px]" title={row.position}>
            {row.position}
          </span>
        </div>
        <div className="text-[11px] text-[#64748B]">
          {row.stats.filled} of {row.stats.need} shifts · {row.stats.pct}%
        </div>
        <div className="h-1 w-full overflow-hidden rounded-sm bg-[#E2E8F0]" aria-hidden>
          <i className="block h-full" style={{ width: `${row.stats.pct}%`, backgroundColor: pctColor(row.stats.pct) }} />
        </div>
      </div>
      {dayKeys.map((dateKey, index) => {
        const shifts = row.cells.get(dateKey) ?? [];
        const need = shifts.length;
        const filled = shifts.filter(isShiftFilled).length;
        const level = coverageLevel(need, filled);
        const dayLabel = formatEastern(days[index], { weekday: "short", month: "short", day: "numeric" });
        const last = index === dayKeys.length - 1;
        const cellBorder = `border-t border-[#F1F5F9] border-r ${last ? "border-r-[#E2E8F0]" : "border-r-[#F1F5F9]"} bg-white p-1`;

        if (!need) {
          return (
            <div key={dateKey} className={cellBorder}>
              <button
                type="button"
                onClick={() => onCellClick(row, dateKey)}
                aria-label={`Add ${row.position} shift on ${dayLabel}`}
                className={`group flex w-full cursor-pointer items-center justify-center rounded-[8px] border border-dashed border-[#E2E8F0] bg-[#FAFBFD] text-lg text-[#CBD5E1] transition hover:border-[color:var(--brand-primary,#BC8B41)] hover:text-[color:var(--brand-primary,#BC8B41)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--brand-primary,#BC8B41)] ${compact ? "h-[46px]" : "h-16"}`}
              >
                <Plus className="h-4 w-4" aria-hidden />
              </button>
            </div>
          );
        }

        const assigned = shifts.filter(isShiftFilled);
        const open = need - filled;
        const firstOpen = shifts.find((shift) => !isShiftFilled(shift));
        const hasCallout = shifts.some((shift) => /call[\s-]?out/i.test(shift.notes ?? ""));
        const compactName = assigned.length
          ? `${firstNameById.get(assigned[0].workerId) ?? "Assigned"}${assigned.length > 1 ? ` +${assigned.length - 1}` : ""}`
          : `${open} open`;

        return (
          <div key={dateKey} className={cellBorder}>
            <button
              type="button"
              onClick={() => onCellClick(row, dateKey)}
              aria-label={`${row.position}, ${dayLabel}: ${filled} of ${need} filled${open ? `, ${open} open` : ""}`}
              title={shifts.map((shift) => `${shortShiftRange(shift.startTime, shift.endTime)} · ${isShiftFilled(shift) ? firstNameById.get(shift.workerId) ?? "Assigned" : "Open"}`).join("\n")}
              className={`flex w-full min-w-0 cursor-pointer flex-col justify-start gap-0.5 overflow-hidden rounded-[8px] border border-[#F1F5F9] bg-white px-2 py-1.5 text-left transition hover:border-[color:var(--brand-primary,#BC8B41)] hover:shadow-[0_2px_8px_rgba(15,23,42,0.08)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--brand-primary,#BC8B41)] ${compact ? "h-[46px]" : "h-16"}`}
              style={{ borderLeft: `3px solid ${LEVEL_EDGE[level]}` }}
            >
              <span className="flex items-baseline gap-1.5">
                <b className="text-[13px] font-bold leading-none" style={{ color: LEVEL_TEXT[level] }}>
                  {filled}/{need}
                </b>
                {hasCallout ? <Phone className="h-3 w-3 self-center text-[#B91C1C]" aria-label="Call-out" /> : null}
              </span>
              {compact ? (
                <span className={`truncate text-[11px] leading-tight ${assigned.length ? "text-[#0F172A]" : "font-medium"}`} style={assigned.length ? undefined : { color: LEVEL_TEXT[level] }}>
                  {compactName}
                </span>
              ) : (
                <span className="flex min-w-0 flex-col text-[11.5px] leading-[1.3] text-[#0F172A]">
                  {assigned.length ? (
                    <>
                      {assigned.slice(0, 2).map((shift) => (
                        <span key={shift.id} className="truncate">
                          {firstNameById.get(shift.workerId) ?? "Assigned"}{" "}
                          <i className="not-italic text-[10.5px] text-[#94A3B8]">{shortShiftRange(shift.startTime, shift.endTime)}</i>
                        </span>
                      ))}
                      {assigned.length > 2 ? <span className="text-[10.5px] text-[#94A3B8]">+{assigned.length - 2} more</span> : null}
                      {open && assigned.length <= 1 && firstOpen ? (
                        <span className="truncate font-medium" style={{ color: LEVEL_TEXT[level] }}>
                          {open} open · {shortShiftRange(firstOpen.startTime, firstOpen.endTime)}
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <span className="truncate font-medium" style={{ color: LEVEL_TEXT[level] }}>
                      {open} open · {shortShiftRange(firstOpen?.startTime, firstOpen?.endTime)}
                    </span>
                  )}
                </span>
              )}
            </button>
          </div>
        );
      })}
    </>
  );
}

function CellDialog({
  target,
  firstNameById,
  onClose,
  onOpenShift,
  onAddShift,
}: {
  target: CoverageCellTarget;
  firstNameById: Map<string, string>;
  onClose: () => void;
  onOpenShift: (shift: EmployeeScheduleShift) => void;
  onAddShift: () => void;
}) {
  const stats = coverageStats(target.shifts);
  const dateLabel = formatEastern(target.dateKey, { weekday: "long", month: "short", day: "numeric" });
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${target.row.position} on ${dateLabel}`}
        className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-[#E2E8F0] px-5 py-4">
          <div className="min-w-0">
            <h3 className="truncate text-base font-bold text-[#0F172A]">{target.row.position}</h3>
            <p className="text-xs text-[#64748B]">
              {dateLabel} · {stats.filled} of {stats.need} filled
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="cursor-pointer rounded-lg p-1 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#0F172A]">
            <X className="h-5 w-5" />
          </button>
        </div>
        <ul className="max-h-[50vh] space-y-2 overflow-y-auto px-5 py-4">
          {target.shifts.map((shift) => {
            const filled = isShiftFilled(shift);
            return (
              <li key={shift.id}>
                <button
                  type="button"
                  onClick={() => onOpenShift(shift)}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-[8px] border border-[#E2E8F0] bg-white px-3 py-2.5 text-left text-sm transition hover:border-[color:var(--brand-primary,#BC8B41)]"
                  style={{ borderLeft: `3px solid ${filled ? LEVEL_EDGE.full : LEVEL_EDGE.gap}` }}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-[#0F172A]">{filled ? firstNameById.get(shift.workerId) ?? "Assigned" : "Open shift"}</span>
                    <span className="block truncate text-xs text-[#64748B]">{shift.facility}</span>
                  </span>
                  <span className="shrink-0 text-xs font-medium text-[#475569]">{shortShiftRange(shift.startTime, shift.endTime)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex justify-end gap-2 border-t border-[#E2E8F0] px-5 py-3">
          <button type="button" onClick={onClose} className="h-9 cursor-pointer rounded-[8px] border border-[#CBD5E1] px-4 text-sm font-semibold text-[#475569] hover:bg-[#F1F5F9]">
            Close
          </button>
          <button
            type="button"
            onClick={onAddShift}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] px-4 text-sm font-semibold text-white transition hover:brightness-95"
            style={{ backgroundColor: BRAND_PRIMARY }}
          >
            <Plus className="h-4 w-4" aria-hidden />
            Add shift
          </button>
        </div>
      </div>
    </div>
  );
}
