"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Check, ChevronDown, MapPin, Phone, Plus, X } from "lucide-react";
import { easternDateString, formatEastern } from "@/lib/datetime/eastern";
import type { EmployeeScheduleEmployee, EmployeeScheduleShift } from "@/lib/scheduling/employee-schedule";
import {
  coverage24Label,
  coverage24Runs,
  coverageLevel,
  coverageStats,
  coverageSummaryLabel,
  coverageCellKey,
  filterCoverageGaps,
  isShiftFilled,
  NO_LOCATION_ID,
  parseCoverageCellKey,
  shortShiftRange,
  type CoverageGroup,
  type CoverageLevel,
  type CoverageRow,
  type CoverageStats,
} from "@/lib/scheduling/schedule-coverage";

export { coverageCellKey, parseCoverageCellKey };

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

const MINI_BAR: Record<CoverageLevel, string> = {
  full: "#047857",
  partial: "#C2410C",
  gap: "#B91C1C",
  empty: "#94A3B8",
};

const C24_FILL: Record<"c" | "o" | "g", string> = {
  c: "#047857",
  o: "#B91C1C",
  g: "repeating-linear-gradient(90deg,#F59E0B 0 2px,transparent 2px 4px)",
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
  /** Week / 2-week Coverage summary. Hidden by default per the prototype. */
  coverageSummaryOn?: boolean;
  showCoverageToggle?: boolean;
  onCoverageSummaryChange?: (on: boolean) => void;
  selectMode?: boolean;
  selectedKeys?: Set<string>;
  onToggleSelect?: (key: string) => void;
  onToggleDaySelect?: (dateKey: string) => void;
  onOpenShift: (shift: EmployeeScheduleShift) => void;
  onAddShift: (prefill: AddShiftPrefill) => void;
  onClearFilters?: () => void;
  hasActiveFilters?: boolean;
};

/** `row.key` already contains `|`, so cell keys use `::` before the date. */
export function CoverageToggle({
  on,
  onToggle,
}: {
  on: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={on}
      aria-pressed={on}
      title={on ? "Hide the Coverage summary row" : "Show the Coverage summary row"}
      className={`inline-flex cursor-pointer items-center gap-0.5 rounded-full border bg-white py-px pl-0.5 pr-1.5 text-[10.5px] font-semibold leading-[1.4] transition ${
        on ? "border-[#155DFC] text-[#155DFC]" : "border-[#E2E8F0] text-[#64748B] hover:border-[#155DFC] hover:text-[#155DFC]"
      }`}
    >
      <svg viewBox="0 0 24 24" className="h-3 w-3" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d={on ? "M6 9l6 6 6-6" : "M9 6l6 6-6 6"} />
      </svg>
      Coverage
    </button>
  );
}

export function CoverageMiniBar({
  stats,
  onOpen,
}: {
  stats: CoverageStats;
  onOpen: () => void;
}) {
  const level = coverageLevel(stats.need, stats.filled);
  const label = coverageSummaryLabel(stats);
  return (
    <button
      type="button"
      onClick={onOpen}
      title={`${label} · click to show the Coverage row`}
      aria-label={`${label} · click to show the Coverage row`}
      className="mx-auto mt-1 block h-[5px] w-[70%] max-w-[90px] cursor-pointer overflow-hidden rounded-[3px] bg-[#E2E8F0] p-0 hover:outline hover:outline-2 hover:outline-offset-1 hover:outline-[#155DFC] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#155DFC]"
    >
      <i className="block h-full rounded-[3px]" style={{ width: `${stats.need ? stats.pct : 0}%`, backgroundColor: MINI_BAR[level] }} />
    </button>
  );
}

export default function ScheduleCoverageGrid({
  days,
  groups,
  employees,
  gapsOnly,
  siteLabel,
  isSmb,
  coverageSummaryOn = false,
  showCoverageToggle = false,
  onCoverageSummaryChange,
  selectMode = false,
  selectedKeys,
  onToggleSelect,
  onToggleDaySelect,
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
    const key = coverageCellKey(row.key, dateKey);
    if (selectMode && shifts.length) {
      onToggleSelect?.(key);
      return;
    }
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

  const cornerLabel = isSmb ? "Location › Dept" : `Client › ${siteLabel}`;
  const cornerTitle = isSmb ? `${siteLabel} › Department › Position` : `Client › ${siteLabel} › Position`;
  const summaryVisible = Boolean(showCoverageToggle && coverageSummaryOn);
  const miniBarsVisible = Boolean(showCoverageToggle && !coverageSummaryOn);
  const headerStickyTop = summaryVisible ? "top-[84px]" : "top-0";

  return (
    <div className="relative">
      <div className="grid" style={gridStyle} role="grid" aria-label="Schedule coverage">
        {/* Day header (sticky) */}
        <div
          role="columnheader"
          className="sticky top-0 z-20 flex flex-col items-start justify-center gap-1 bg-[#F8FAFC] px-2 pb-2 pt-3 text-[11px] font-semibold uppercase leading-4 tracking-[0.6px] text-[#64748B]"
        >
          <span className="max-w-full truncate" title={cornerTitle}>
            {cornerLabel}
          </span>
          {showCoverageToggle && onCoverageSummaryChange ? (
            <CoverageToggle on={coverageSummaryOn} onToggle={() => onCoverageSummaryChange(!coverageSummaryOn)} />
          ) : null}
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
              {miniBarsVisible && onCoverageSummaryChange ? (
                <CoverageMiniBar stats={dayStats[index]} onOpen={() => onCoverageSummaryChange(true)} />
              ) : null}
              {onToggleDaySelect ? (
                <button
                  type="button"
                  aria-label={`Select ${formatEastern(day, { weekday: "long", month: "long", day: "numeric" })}`}
                  onClick={() => onToggleDaySelect(key)}
                  className={`mx-auto mt-1 flex h-4 w-4 items-center justify-center rounded-[4px] border-[1.5px] ${
                    selectedKeys && [...selectedKeys].some((item) => parseCoverageCellKey(item).dateKey === key)
                      ? "border-[#155DFC] bg-[#155DFC] text-white"
                      : "border-[#CBD5E1] bg-white text-transparent hover:border-[#155DFC]"
                  }`}
                >
                  <Check className="h-3 w-3" />
                </button>
              ) : null}
            </div>
          );
        })}

        {summaryVisible ? (
          <>
            <div className={`sticky ${headerStickyTop} z-10 flex items-center bg-[#F8FAFC] px-2 pb-2 pt-1.5 text-[11px] font-semibold text-[#64748B]`}>
              Coverage
            </div>
            {dayStats.map((stats, index) => {
              const level = coverageLevel(stats.need, stats.filled);
              const theme = HEADER_BAR[level];
              return (
                <div key={dayKeys[index]} className={`sticky ${headerStickyTop} z-10 bg-[#F8FAFC] px-1.5 pb-2 pt-1.5`}>
                  <div
                    className={`flex flex-col justify-center gap-0.5 rounded-[7px] px-2 py-1.5 text-[11px] font-bold leading-snug ${compact ? "min-h-[32px]" : "min-h-[48px]"}`}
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
          </>
        ) : null}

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
                                    selectMode={selectMode}
                                    selectedKeys={selectedKeys}
                                    onToggleSelect={onToggleSelect}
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
  selectMode,
  selectedKeys,
  onToggleSelect,
  onCellClick,
}: {
  row: CoverageRow;
  days: Date[];
  dayKeys: string[];
  compact: boolean;
  firstNameById: Map<string, string>;
  selectMode: boolean;
  selectedKeys?: Set<string>;
  onToggleSelect?: (key: string) => void;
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
                className={`group flex w-full cursor-pointer items-center justify-center rounded-[8px] border border-dashed border-transparent bg-transparent text-lg text-[#E2E8F0] transition hover:border-[#E2E8F0] hover:bg-[#FAFBFD] hover:text-[color:var(--brand-primary,#BC8B41)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--brand-primary,#BC8B41)] ${compact ? "h-[46px]" : "h-16"}`}
              >
                <Plus className="h-4 w-4" aria-hidden />
              </button>
            </div>
          );
        }

        return (
          <CoverageDayCell
            key={dateKey}
            row={row}
            dateKey={dateKey}
            shifts={shifts}
            compact={compact}
            dayLabel={dayLabel}
            cellBorder={cellBorder}
            firstNameById={firstNameById}
            selectMode={selectMode}
            selected={Boolean(selectedKeys?.has(coverageCellKey(row.key, dateKey)))}
            onToggleSelect={onToggleSelect ? () => onToggleSelect(coverageCellKey(row.key, dateKey)) : undefined}
            onCellClick={onCellClick}
          />
        );
      })}
    </>
  );
}

function CoverageDayCell({
  row,
  dateKey,
  shifts,
  compact,
  dayLabel,
  cellBorder,
  firstNameById,
  selectMode,
  selected,
  onToggleSelect,
  onCellClick,
}: {
  row: CoverageRow;
  dateKey: string;
  shifts: EmployeeScheduleShift[];
  compact: boolean;
  dayLabel: string;
  cellBorder: string;
  firstNameById: Map<string, string>;
  selectMode: boolean;
  selected: boolean;
  onToggleSelect?: () => void;
  onCellClick: (row: CoverageRow, dateKey: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const need = shifts.length;
  const filled = shifts.filter(isShiftFilled).length;
  const open = need - filled;
  const level = coverageLevel(need, filled);
  const assigned = shifts.filter(isShiftFilled);
  const hasCallout = shifts.some((shift) => /call[\s-]?out/i.test(shift.notes ?? ""));
  const compactName = assigned.length
    ? `${firstNameById.get(assigned[0].workerId) ?? "Assigned"}${assigned.length > 1 ? ` +${assigned.length - 1}` : ""}`
    : `${open} open`;
  const ordered = shifts.slice().sort((a, b) => a.startTime.localeCompare(b.startTime) || a.id.localeCompare(b.id));
  const visible = expanded || ordered.length <= 4 ? ordered : ordered.slice(0, 3);
  const runs = coverage24Runs(ordered);
  const coverageLabel = coverage24Label(runs);

  return (
    <div className={cellBorder}>
      <div
        className={`group relative flex w-full min-w-0 flex-col justify-start gap-0.5 overflow-hidden rounded-[8px] border bg-white text-left transition hover:border-[color:var(--brand-primary,#BC8B41)] hover:shadow-[0_2px_8px_rgba(15,23,42,0.08)] ${selected ? "border-[#155DFC] ring-2 ring-[#155DFC]/30" : "border-[#F1F5F9]"} ${compact ? "h-[46px]" : "min-h-16 pb-3"}`}
        style={{ borderLeft: `3px solid ${LEVEL_EDGE[level]}` }}
      >
        {onToggleSelect ? (
          <button
            type="button"
            aria-label={selected ? "Unselect cell" : "Select cell"}
            aria-pressed={selected}
            onClick={(event) => {
              event.stopPropagation();
              onToggleSelect();
            }}
            className={`absolute left-1 top-1 z-10 flex h-4 w-4 items-center justify-center rounded-[4px] border-[1.5px] ${
              selected ? "border-[#155DFC] bg-[#155DFC] text-white" : "border-[#94A3B8] bg-white text-transparent"
            }`}
          >
            <Check className="h-3 w-3" />
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => onCellClick(row, dateKey)}
          aria-label={`${row.position}, ${dayLabel}: ${filled} of ${need} filled${open ? `, ${open} open` : ""}`}
          title={ordered.map((shift) => `${shortShiftRange(shift.startTime, shift.endTime)} · ${isShiftFilled(shift) ? firstNameById.get(shift.workerId) ?? "Assigned" : "Open"}`).join("\n")}
          className={`flex w-full min-w-0 cursor-pointer flex-col justify-start gap-0.5 py-1.5 pr-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--brand-primary,#BC8B41)] ${onToggleSelect ? "pl-6" : "px-2"}`}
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
              {visible.map((shift) =>
                isShiftFilled(shift) ? (
                  <span key={shift.id} className="truncate">
                    {firstNameById.get(shift.workerId) ?? "Assigned"}{" "}
                    <i className="not-italic text-[10.5px] text-[#94A3B8]">{shortShiftRange(shift.startTime, shift.endTime)}</i>
                  </span>
                ) : (
                  <span key={shift.id} className="truncate font-semibold" style={{ color: LEVEL_TEXT[level] }}>
                    1 {/call[\s-]?out/i.test(shift.notes ?? "") ? "call-out" : "open"} · {shortShiftRange(shift.startTime, shift.endTime)}
                  </span>
                )
              )}
            </span>
          )}
        </button>
        {!compact && ordered.length > 4 ? (
          <button
            type="button"
            className="px-2 pb-1 text-left text-[10.5px] font-medium text-[#155DFC]"
            aria-expanded={expanded}
            onClick={() => setExpanded((current) => !current)}
          >
            {expanded ? "Show less" : `+${ordered.length - 3} more`}
          </button>
        ) : null}
        {!compact && runs.length ? (
          <span className="absolute bottom-1 left-2 right-2 h-1 overflow-hidden rounded-[2px] bg-[#F1F5F9]" title={coverageLabel} aria-label={coverageLabel}>
            {runs.map((run) => (
              <i
                key={`${run.kind}-${run.start}`}
                className="absolute top-0 bottom-0"
                style={{
                  left: `${(run.start / 24) * 100}%`,
                  width: `${((run.end - run.start) / 24) * 100}%`,
                  background: C24_FILL[run.kind],
                }}
              />
            ))}
          </span>
        ) : null}
      </div>
    </div>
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
