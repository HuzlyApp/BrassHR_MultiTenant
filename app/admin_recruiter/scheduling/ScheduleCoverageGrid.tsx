"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Check, ChevronDown, Copy, List, MapPin, Phone, Plus, SquareCheck, StickyNote, User } from "lucide-react";
import { easternDateString, formatEastern } from "@/lib/datetime/eastern";
import {
  effectiveShiftStatus,
  shiftAccentColor,
  shiftHasUnpublishedChange,
  type EmployeeScheduleEmployee,
  type EmployeeScheduleShift,
} from "@/lib/scheduling/employee-schedule";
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
import { positionBadgeTheme } from "@/lib/scheduling/schedule-match";
import { takeVisibleLocations, useLazyReveal } from "@/lib/scheduling/use-lazy-reveal";

export { coverageCellKey, parseCoverageCellKey };

/**
 * Coverage grid (reference: docs/BrassHR_Final_Prototype.html → Schedule, Week).
 * Rows are Client → Location → Department → Position; each day cell shows filled/needed,
 * stacked shift lines, a 24-hour coverage bar, hover quick actions, and context menu.
 * Status colours are semantic (green / amber / red); structural accents use tenant brand CSS vars.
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

function pctColor(pct: number): string {
  return pct >= 95 ? "#10B981" : pct >= 60 ? "#F97316" : "#EF4444";
}

function pctBadge(pct: number): { bg: string; text: string } {
  return pct >= 95
    ? { bg: "#ECFDF5", text: "#047857" }
    : pct >= 75
      ? { bg: "#FFF7ED", text: "#C2410C" }
      : { bg: "#FEF2F2", text: "#B91C1C" };
}

export type CoverageCellTarget = {
  row: CoverageRow;
  dateKey: string;
  shifts: EmployeeScheduleShift[];
  locationName: string;
  initialFindOpen?: boolean;
};

export type AddShiftPrefill = {
  date: string;
  dates?: string[];
  facilityId: string | null;
  departmentId: string | null;
  title: string;
};

type ContextMenuState = {
  x: number;
  y: number;
  row: CoverageRow;
  locationName: string;
  dateKey: string;
  shifts: EmployeeScheduleShift[];
};

type DragSelectState = {
  rowKey: string;
  row: CoverageRow;
  startIndex: number;
  endIndex: number;
};

type ScheduleCoverageGridProps = {
  days: Date[];
  groups: CoverageGroup[];
  employees: EmployeeScheduleEmployee[];
  gapsOnly: boolean;
  siteLabel: string;
  isSmb: boolean;
  coverageSummaryOn?: boolean;
  showCoverageToggle?: boolean;
  onCoverageSummaryChange?: (on: boolean) => void;
  selectMode?: boolean;
  selectedKeys?: Set<string>;
  hasClipboard?: boolean;
  onToggleSelect?: (key: string) => void;
  onToggleDaySelect?: (dateKey: string) => void;
  onCopyCell?: (rowKey: string, dateKey: string, shifts: EmployeeScheduleShift[]) => void;
  onPasteCell?: (dateKey: string) => void;
  onOpenCell: (target: CoverageCellTarget) => void;
  onAddShift: (prefill: AddShiftPrefill) => void;
  onClearFilters?: () => void;
  hasActiveFilters?: boolean;
  dayNoteCountByDate?: Map<string, number>;
  onOpenDayNotes?: (dateKey: string) => void;
  forceCompact?: boolean;
  highlightUnconfirmed?: boolean;
};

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
      style={
        on
          ? { borderColor: BRAND_PRIMARY, color: BRAND_PRIMARY }
          : undefined
      }
      className={`inline-flex cursor-pointer items-center gap-0.5 rounded-full border bg-white py-px pl-0.5 pr-1.5 text-[10.5px] font-semibold leading-[1.4] transition ${
        on
          ? ""
          : "border-[#E2E8F0] text-[#64748B] hover:border-[color:var(--brand-primary,#BC8B41)] hover:text-[color:var(--brand-primary,#BC8B41)]"
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        className="h-3 w-3"
        aria-hidden
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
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
      className="mx-auto mt-1 block h-[5px] w-[70%] max-w-[90px] cursor-pointer overflow-hidden rounded-[3px] bg-[#E2E8F0] p-0 hover:outline hover:outline-2 hover:outline-offset-1 hover:outline-[color:var(--brand-primary,#BC8B41)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[color:var(--brand-primary,#BC8B41)]"
    >
      <i
        className="block h-full rounded-[3px]"
        style={{ width: `${stats.need ? stats.pct : 0}%`, backgroundColor: MINI_BAR[level] }}
      />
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
  hasClipboard = false,
  onToggleSelect,
  onToggleDaySelect,
  onCopyCell,
  onPasteCell,
  onOpenCell,
  onAddShift,
  onClearFilters,
  hasActiveFilters = false,
  dayNoteCountByDate,
  onOpenDayNotes,
  forceCompact = false,
  highlightUnconfirmed = true,
}: ScheduleCoverageGridProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [dragSelect, setDragSelect] = useState<DragSelectState | null>(null);
  const suppressNextEmptyClickRef = useRef(false);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);

  const compact = forceCompact || days.length > 7;
  const todayKey = easternDateString(new Date());
  const dayKeys = useMemo(() => days.map((day) => easternDateString(day)), [days]);
  const firstNameById = useMemo(
    () =>
      new Map(
        employees.map((employee) => [
          employee.id,
          employee.name.trim().split(/\s+/)[0] || employee.name,
        ])
      ),
    [employees]
  );
  const visibleGroups = useMemo(
    () => (gapsOnly ? filterCoverageGaps(groups) : groups),
    [groups, gapsOnly]
  );
  const locationTotal = useMemo(
    () => visibleGroups.reduce((sum, group) => sum + group.locations.length, 0),
    [visibleGroups],
  );
  const { visibleCount, sentinelRef, hasMore } = useLazyReveal(
    locationTotal,
    6,
    `${dayKeys.join(",")}:${gapsOnly ? "gaps" : "all"}:${locationTotal}`,
  );
  const renderedGroups = useMemo(
    () => takeVisibleLocations(visibleGroups, visibleCount),
    [visibleCount, visibleGroups],
  );

  const dayStats = useMemo(() => {
    const byDay = new Map<string, EmployeeScheduleShift[]>();
    for (const group of groups)
      for (const location of group.locations)
        for (const department of location.departments)
          for (const row of department.rows)
            for (const [dateKey, cell] of row.cells)
              byDay.set(dateKey, [...(byDay.get(dateKey) ?? []), ...cell]);
    return dayKeys.map((key) => coverageStats(byDay.get(key) ?? []));
  }, [groups, dayKeys]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = (event: MouseEvent) => {
      if (contextMenuRef.current?.contains(event.target as Node)) return;
      setContextMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setContextMenu(null);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (!dragSelect) return;
    const onMouseUp = () => {
      const lo = Math.min(dragSelect.startIndex, dragSelect.endIndex);
      const hi = Math.max(dragSelect.startIndex, dragSelect.endIndex);
      const selectedDates = dayKeys.slice(lo, hi + 1);
      setDragSelect(null);
      if (selectedDates.length >= 2) {
        suppressNextEmptyClickRef.current = true;
        window.setTimeout(() => {
          suppressNextEmptyClickRef.current = false;
        }, 50);
        onAddShift({
          date: selectedDates[0],
          dates: selectedDates,
          facilityId: dragSelect.row.facilityId,
          departmentId: dragSelect.row.departmentId,
          title: dragSelect.row.position,
        });
      }
    };
    window.addEventListener("mouseup", onMouseUp);
    return () => window.removeEventListener("mouseup", onMouseUp);
  }, [dragSelect, dayKeys, onAddShift]);

  const gridStyle: CSSProperties = {
    gridTemplateColumns: `${compact ? 176 : 200}px repeat(${days.length}, minmax(${compact ? 56 : 124}px, 1fr))`,
    minWidth: compact
      ? Math.max(1100, 176 + days.length * 60)
      : days.length === 1
        ? 520
        : 1090,
  };

  const toggle = (key: string) =>
    setCollapsed((current) => ({ ...current, [key]: !current[key] }));

  const handleCellClick = (
    row: CoverageRow,
    locationName: string,
    dateKey: string,
    initialFindOpen = false
  ) => {
    const shifts = row.cells.get(dateKey) ?? [];
    const key = coverageCellKey(row.key, dateKey);
    if (selectMode && shifts.length) {
      onToggleSelect?.(key);
      return;
    }
    if (shifts.length === 0) {
      if (suppressNextEmptyClickRef.current) return;
      onAddShift({
        date: dateKey,
        facilityId: row.facilityId,
        departmentId: row.departmentId,
        title: row.position,
      });
      return;
    }
    onOpenCell({ row, dateKey, shifts, locationName, initialFindOpen });
  };

  const cornerLabel = isSmb ? "Location › Dept" : `Client › ${siteLabel}`;
  const cornerTitle = isSmb
    ? `${siteLabel} › Department › Position`
    : `Client › ${siteLabel} › Position`;
  const summaryVisible = Boolean(showCoverageToggle && coverageSummaryOn);
  const miniBarsVisible = Boolean(showCoverageToggle && !coverageSummaryOn);
  const headerStickyTop = summaryVisible ? "top-[84px]" : "top-0";

  const dragHighlight = (rowKey: string, dayIndex: number) => {
    if (!dragSelect || dragSelect.rowKey !== rowKey) return false;
    const lo = Math.min(dragSelect.startIndex, dragSelect.endIndex);
    const hi = Math.max(dragSelect.startIndex, dragSelect.endIndex);
    return dayIndex >= lo && dayIndex <= hi;
  };

  return (
    <div className="relative">
      <div className="grid" style={gridStyle} role="grid" aria-label="Schedule coverage">
        {/* Corner & Day headers (sticky) */}
        <div
          role="columnheader"
          className="sticky left-0 top-0 z-30 flex flex-col items-start justify-center gap-1 border-b border-[#E2E8F0] bg-[#F8FAFC] px-2 pb-2 pt-3 text-[11px] font-semibold uppercase leading-4 tracking-[0.6px] text-[#64748B]"
        >
          <span className="max-w-full truncate" title={cornerTitle}>
            {cornerLabel}
          </span>
          {showCoverageToggle && onCoverageSummaryChange ? (
            <CoverageToggle
              on={coverageSummaryOn}
              onToggle={() => onCoverageSummaryChange(!coverageSummaryOn)}
            />
          ) : null}
        </div>

        {days.map((day, index) => {
          const key = dayKeys[index];
          const isToday = key === todayKey;
          const daySelected = Boolean(
            selectedKeys &&
              [...selectedKeys].some((item) => parseCoverageCellKey(item).dateKey === key)
          );
          const noteCount = dayNoteCountByDate?.get(key) ?? 0;
          return (
            <div
              key={key}
              role="columnheader"
              aria-label={formatEastern(day, {
                weekday: "long",
                month: "long",
                day: "numeric",
              })}
              className="group/hdr relative sticky top-0 z-20 border-b border-[#E2E8F0] bg-[#F8FAFC] px-1 pb-1.5 pt-3 text-center"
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
              <button
                type="button"
                onClick={() =>
                  onAddShift({ date: key, facilityId: null, departmentId: null, title: "" })
                }
                title="Quick add a shift on this day"
                className={`mx-auto mt-0.5 inline-block min-w-8 cursor-pointer rounded-full px-1.5 font-bold leading-7 transition ${
                  compact ? "text-sm" : "text-lg"
                } ${
                  isToday
                    ? "text-white"
                    : "text-[#0F172A] hover:bg-[color:color-mix(in_srgb,var(--brand-primary,#BC8B41)_15%,transparent)]"
                }`}
                style={isToday ? { backgroundColor: BRAND_SECONDARY } : undefined}
              >
                {formatEastern(day, { day: "numeric" })}
              </button>
              {miniBarsVisible && onCoverageSummaryChange ? (
                <CoverageMiniBar
                  stats={dayStats[index]}
                  onOpen={() => onCoverageSummaryChange(true)}
                />
              ) : null}
              {selectMode && onToggleDaySelect ? (
                <button
                  type="button"
                  aria-label={`Select ${formatEastern(day, {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                  })}`}
                  onClick={() => onToggleDaySelect(key)}
                  style={
                    daySelected
                      ? { borderColor: BRAND_PRIMARY, backgroundColor: BRAND_PRIMARY }
                      : undefined
                  }
                  className={`mx-auto mt-1 flex h-4 w-4 cursor-pointer items-center justify-center rounded-[4px] border-[1.5px] ${
                    daySelected
                      ? "text-white"
                      : "border-[#CBD5E1] bg-white text-transparent hover:border-[color:var(--brand-primary,#BC8B41)]"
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
            <div
              className={`sticky left-0 ${headerStickyTop} z-20 flex items-center border-b border-[#E2E8F0] bg-[#F8FAFC] px-2 pb-2 pt-1.5 text-[11px] font-semibold text-[#64748B]`}
            >
              Coverage
            </div>
            {dayStats.map((stats, index) => {
              const level = coverageLevel(stats.need, stats.filled);
              const theme = HEADER_BAR[level];
              return (
                <div
                  key={dayKeys[index]}
                  className={`sticky ${headerStickyTop} z-10 border-b border-[#E2E8F0] bg-[#F8FAFC] px-1.5 pb-2 pt-1.5`}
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
                    title={
                      stats.need ? `${stats.filled} of ${stats.need} shifts filled` : "No shifts"
                    }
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
          </>
        ) : null}

        {visibleGroups.length === 0 ? (
          <div className="col-span-full flex flex-col items-center gap-3 rounded-[10px] border border-dashed border-[#E2E8F0] bg-white px-4 py-12 text-center text-sm text-[#64748B]">
            {gapsOnly
              ? "Every shift in this range is covered."
              : "No shifts scheduled for this date range."}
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

        {renderedGroups.map((group) => {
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
                  subtitle={`Client · ${group.locations.length} ${
                    group.locations.length === 1
                      ? siteLabel.toLowerCase()
                      : `${siteLabel.toLowerCase()}s`
                  }`}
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
                    const namedDepartments = location.departments.filter(
                      (department) => department.name
                    ).length;
                    return (
                      <GroupBlock key={locationKey}>
                        <BandButton
                          level={group.client ? "location" : "client"}
                          collapsed={locationCollapsed}
                          onToggle={() => toggle(locationKey)}
                          title={location.name}
                          showPin={location.id !== NO_LOCATION_ID}
                          subtitle={
                            !group.client && namedDepartments
                              ? `${namedDepartments} department${
                                  namedDepartments === 1 ? "" : "s"
                                }`
                              : undefined
                          }
                          filled={location.stats.filled}
                          need={location.stats.need}
                          pct={location.stats.pct}
                        />
                        {locationCollapsed
                          ? null
                          : location.departments.map((department) => (
                              <GroupBlock key={`${locationKey}|${department.id ?? ""}`}>
                                {department.name ? (
                                  <div
                                    className="col-span-full flex items-center gap-2.5 border-t border-[#E2E8F0] bg-[#F1F5F9] px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.6px]"
                                    style={{ color: BRAND_SECONDARY }}
                                  >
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
                                    highlightUnconfirmed={highlightUnconfirmed}
                                    firstNameById={firstNameById}
                                    selectMode={selectMode}
                                    selectedKeys={selectedKeys}
                                    isDragHighlighted={(dayIdx) => dragHighlight(row.key, dayIdx)}
                                    onDragStart={(dayIdx) =>
                                      setDragSelect({
                                        rowKey: row.key,
                                        row,
                                        startIndex: dayIdx,
                                        endIndex: dayIdx,
                                      })
                                    }
                                    onDragEnter={(dayIdx) =>
                                      setDragSelect((current) =>
                                        current && current.rowKey === row.key
                                          ? { ...current, endIndex: dayIdx }
                                          : current
                                      )
                                    }
                                    onToggleSelect={onToggleSelect}
                                    onCopyCell={onCopyCell}
                                    onContextMenu={(event, dateKey, shifts) => {
                                      event.preventDefault();
                                      setContextMenu({
                                        x: Math.min(event.clientX, window.innerWidth - 230),
                                        y: Math.min(event.clientY, window.innerHeight - 220),
                                        row,
                                        locationName: location.name,
                                        dateKey,
                                        shifts,
                                      });
                                    }}
                                    onCellClick={(r, dateKey, initialFindOpen) =>
                                      handleCellClick(r, location.name, dateKey, initialFindOpen)
                                    }
                                    onAddCell={(r, dateKey) =>
                                      onAddShift({
                                        date: dateKey,
                                        facilityId: r.facilityId,
                                        departmentId: r.departmentId,
                                        title: r.position,
                                      })
                                    }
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
        {hasMore ? (
          <div
            ref={sentinelRef}
            className="col-span-full px-3 py-4 text-center text-xs font-medium text-[#64748B]"
          >
            Loading more locations…
          </div>
        ) : null}
      </div>

      {/* Right-click context menu (prototype ctx) */}
      {contextMenu ? (
        <div
          ref={contextMenuRef}
          role="menu"
          aria-label="Cell actions"
          onMouseDown={(event) => event.stopPropagation()}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="fixed z-50 min-w-[210px] rounded-[12px] border border-[#E2E8F0] bg-white p-1.5 shadow-[0_12px_32px_rgba(15,23,42,0.2)]"
        >
          <div className="px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wide text-[#64748B]">
            {contextMenu.row.position} ·{" "}
            {formatEastern(contextMenu.dateKey, { month: "short", day: "numeric" })}
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const { row, dateKey } = contextMenu;
              setContextMenu(null);
              onAddShift({
                date: dateKey,
                facilityId: row.facilityId,
                departmentId: row.departmentId,
                title: row.position,
              });
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
          >
            <Plus className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
            Add shift here…
          </button>
          {contextMenu.shifts.length > 0 ? (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const { row, locationName, dateKey, shifts } = contextMenu;
                  setContextMenu(null);
                  onOpenCell({ row, locationName, dateKey, shifts });
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
              >
                <List className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                Open details &amp; assign
              </button>
              {onCopyCell ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const { row, dateKey, shifts } = contextMenu;
                    setContextMenu(null);
                    onCopyCell(row.key, dateKey, shifts);
                  }}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                >
                  <Copy className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                  Copy cell
                </button>
              ) : null}
            </>
          ) : null}
          {hasClipboard && onPasteCell ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const { dateKey } = contextMenu;
                setContextMenu(null);
                onPasteCell(dateKey);
              }}
              className="flex w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              <Copy className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
              Paste copied shifts here
            </button>
          ) : null}
          {contextMenu.shifts.length > 0 && onToggleSelect ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const key = coverageCellKey(contextMenu.row.key, contextMenu.dateKey);
                setContextMenu(null);
                onToggleSelect(key);
              }}
              className="flex w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              <SquareCheck className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
              {selectedKeys?.has(coverageCellKey(contextMenu.row.key, contextMenu.dateKey))
                ? "Unselect cell"
                : "Select for bulk actions"}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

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
        className={`h-4 w-4 shrink-0 transition-transform ${collapsed ? "-rotate-90" : ""} ${
          isBand ? "text-white/70" : "text-[#64748B]"
        }`}
        aria-hidden
      />
      {showPin ? (
        <MapPin
          className={`h-3.5 w-3.5 shrink-0 ${isBand ? "text-white/80" : "text-[#0F172A]"}`}
          aria-hidden
        />
      ) : null}
      <span className={`truncate font-semibold ${isBand ? "text-[14.5px]" : "text-sm"}`}>
        {title}
      </span>
      {subtitle ? (
        <span className={`truncate text-xs ${isBand ? "text-white/70" : "text-[#64748B]"}`}>
          {subtitle}
        </span>
      ) : null}
      <span
        className={`ml-auto flex shrink-0 items-center gap-2 text-xs ${
          isBand ? "text-white/85" : "text-[#64748B]"
        }`}
      >
        {filled}/{need} filled
        <span
          className="rounded-[6px] px-1.5 py-0.5 text-[11px] font-semibold"
          style={
            isBand
              ? { backgroundColor: "rgba(255,255,255,0.92)", color: badge.text }
              : { backgroundColor: badge.bg, color: badge.text }
          }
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
  highlightUnconfirmed,
  firstNameById,
  selectMode,
  selectedKeys,
  isDragHighlighted,
  onDragStart,
  onDragEnter,
  onToggleSelect,
  onCopyCell,
  onContextMenu,
  onCellClick,
  onAddCell,
}: {
  row: CoverageRow;
  days: Date[];
  dayKeys: string[];
  compact: boolean;
  highlightUnconfirmed: boolean;
  firstNameById: Map<string, string>;
  selectMode: boolean;
  selectedKeys?: Set<string>;
  isDragHighlighted: (dayIndex: number) => boolean;
  onDragStart: (dayIndex: number) => void;
  onDragEnter: (dayIndex: number) => void;
  onToggleSelect?: (key: string) => void;
  onCopyCell?: (rowKey: string, dateKey: string, shifts: EmployeeScheduleShift[]) => void;
  onContextMenu: (event: React.MouseEvent, dateKey: string, shifts: EmployeeScheduleShift[]) => void;
  onCellClick: (row: CoverageRow, dateKey: string, initialFindOpen?: boolean) => void;
  onAddCell: (row: CoverageRow, dateKey: string) => void;
}) {
  const badge = positionBadgeTheme(row.abbreviation);
  return (
    <>
      <div
        role="rowheader"
        className="sticky left-0 z-10 flex min-w-0 flex-col justify-center gap-1 border-l border-t border-[#E2E8F0] border-t-[#F1F5F9] bg-white py-2 pl-3 pr-2"
      >
        <div className="flex min-w-0 items-center gap-2 font-semibold text-[#0F172A]">
          <span
            className="shrink-0 rounded-[5px] px-1.5 py-0.5 text-[10px] font-bold leading-4"
            style={{ backgroundColor: badge.bg, color: badge.text }}
          >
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
          <i
            className="block h-full"
            style={{ width: `${row.stats.pct}%`, backgroundColor: pctColor(row.stats.pct) }}
          />
        </div>
      </div>
      {dayKeys.map((dateKey, index) => {
        const shifts = row.cells.get(dateKey) ?? [];
        const need = shifts.length;
        const dayLabel = formatEastern(days[index], {
          weekday: "short",
          month: "short",
          day: "numeric",
        });
        const last = index === dayKeys.length - 1;
        const cellBorder = `border-t border-[#F1F5F9] border-r ${
          last ? "border-r-[#E2E8F0]" : "border-r-[#F1F5F9]"
        } bg-white p-1`;

        if (!need) {
          const draggingThis = isDragHighlighted(index);
          return (
            <div
              key={dateKey}
              className={cellBorder}
              onMouseEnter={() => onDragEnter(index)}
              onContextMenu={(event) => onContextMenu(event, dateKey, [])}
            >
              <button
                type="button"
                onMouseDown={(event) => {
                  if (event.button === 0) onDragStart(index);
                }}
                onClick={() => onCellClick(row, dateKey)}
                aria-label={`Add ${row.position} shift on ${dayLabel}`}
                title="Add a shift · drag across days to add several"
                style={
                  draggingThis
                    ? {
                        borderColor: BRAND_PRIMARY,
                        backgroundColor: `color-mix(in srgb, ${BRAND_PRIMARY} 10%, white)`,
                        color: BRAND_PRIMARY,
                      }
                    : undefined
                }
                className={`group flex w-full cursor-pointer select-none items-center justify-center rounded-[8px] border border-dashed transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--brand-primary,#BC8B41)] ${
                  draggingThis
                    ? ""
                    : "border-[#E2E8F0] bg-transparent hover:border-[color:var(--brand-primary,#BC8B41)] hover:bg-[#FAFBFD]"
                } ${compact ? "h-[46px]" : "h-16"}`}
              >
                <span className="text-sm font-semibold tracking-wide text-[#CBD5E1] group-hover:hidden" aria-hidden>
                  --
                </span>
                <Plus className="hidden h-4 w-4 text-[color:var(--brand-primary,#BC8B41)] group-hover:block" aria-hidden />
              </button>
            </div>
          );
        }

        return (
          <CoverageDayCell
            key={dateKey}
            row={row}
            shifts={shifts}
            compact={compact}
            highlightUnconfirmed={highlightUnconfirmed}
            dayLabel={dayLabel}
            cellBorder={cellBorder}
            firstNameById={firstNameById}
            selectMode={selectMode}
            selected={Boolean(selectedKeys?.has(coverageCellKey(row.key, dateKey)))}
            onToggleSelect={
              onToggleSelect ? () => onToggleSelect(coverageCellKey(row.key, dateKey)) : undefined
            }
            onCopyCell={
              onCopyCell ? () => onCopyCell(row.key, dateKey, shifts) : undefined
            }
            onContextMenu={(event) => onContextMenu(event, dateKey, shifts)}
            onCellClick={(initialFindOpen) => onCellClick(row, dateKey, initialFindOpen)}
            onAddCell={() => onAddCell(row, dateKey)}
          />
        );
      })}
    </>
  );
}

function CoverageDayCell({
  row,
  shifts,
  compact,
  highlightUnconfirmed,
  dayLabel,
  cellBorder,
  firstNameById,
  selectMode,
  selected,
  onToggleSelect,
  onCopyCell,
  onContextMenu,
  onCellClick,
  onAddCell,
}: {
  row: CoverageRow;
  shifts: EmployeeScheduleShift[];
  compact: boolean;
  highlightUnconfirmed: boolean;
  dayLabel: string;
  cellBorder: string;
  firstNameById: Map<string, string>;
  selectMode: boolean;
  selected: boolean;
  onToggleSelect?: () => void;
  onCopyCell?: () => void;
  onContextMenu: (event: React.MouseEvent) => void;
  onCellClick: (initialFindOpen?: boolean) => void;
  onAddCell: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const need = shifts.length;
  const filled = shifts.filter(isShiftFilled).length;
  const open = need - filled;
  const level = coverageLevel(need, filled);
  const assigned = shifts.filter(isShiftFilled);
  const hasCallout = shifts.some(
    (shift) => effectiveShiftStatus(shift) === "callout" || /call[\s-]?out/i.test(shift.notes ?? ""),
  );
  const hasUnpublished = shifts.some((shift) => shiftHasUnpublishedChange(shift));
  const compactName = assigned.length
    ? `${firstNameById.get(assigned[0].workerId) ?? "Assigned"}${
        assigned.length > 1 ? ` +${assigned.length - 1}` : ""
      }`
    : `${open} open`;
  const ordered = shifts
    .slice()
    .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.id.localeCompare(b.id));
  const visible = expanded || ordered.length <= 4 ? ordered : ordered.slice(0, 3);
  const runs = coverage24Runs(ordered);
  const coverageLabel = coverage24Label(runs);

  return (
    <div className={cellBorder} onContextMenu={onContextMenu}>
      <div
        className={`group relative flex w-full min-w-0 flex-col justify-start gap-0.5 overflow-hidden rounded-[8px] border bg-white text-left transition hover:border-[color:var(--brand-primary,#BC8B41)] hover:shadow-[0_2px_8px_rgba(15,23,42,0.08)] ${
          selected ? "ring-2" : "border-[#F1F5F9]"
        } ${compact ? "h-[46px]" : "min-h-16 pb-3"}`}
        style={{
          borderLeftWidth: "3px",
          borderLeftStyle: "solid",
          borderLeftColor: LEVEL_EDGE[level],
          ...(selected
            ? {
                borderTopColor: BRAND_PRIMARY,
                borderRightColor: BRAND_PRIMARY,
                borderBottomColor: BRAND_PRIMARY,
                boxShadow: `0 0 0 2px color-mix(in srgb, ${BRAND_PRIMARY} 28%, transparent)`,
              }
            : null),
        }}
      >
        {/* Hover quick-action toolbar (prototype .hx) */}
        {!compact && !selectMode ? (
          <div className="pointer-events-none absolute right-1 top-1 z-10 hidden items-center gap-0.5 rounded-[7px] border border-[#E2E8F0] bg-white/95 p-0.5 shadow-sm group-hover:pointer-events-auto group-hover:flex">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onCellClick(open > 0);
              }}
              title={open > 0 ? "Assign someone" : "View shifts"}
              aria-label={open > 0 ? "Assign someone" : "View shifts"}
              className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-[5px] text-[#334155] hover:bg-[#F1F5F9] hover:text-[color:var(--brand-secondary,#012352)]"
            >
              <User className="h-3 w-3" aria-hidden />
            </button>
            {onCopyCell ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onCopyCell();
                }}
                title="Copy this cell"
                aria-label="Copy this cell"
                className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-[5px] text-[#334155] hover:bg-[#F1F5F9] hover:text-[color:var(--brand-secondary,#012352)]"
              >
                <Copy className="h-3 w-3" aria-hidden />
              </button>
            ) : null}
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onAddCell();
              }}
              title="Add another shift"
              aria-label="Add another shift"
              className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-[5px] text-[#334155] hover:bg-[#F1F5F9] hover:text-[color:var(--brand-secondary,#012352)]"
            >
              <Plus className="h-3 w-3" aria-hidden />
            </button>
          </div>
        ) : null}

        {onToggleSelect ? (
          <button
            type="button"
            aria-label={selected ? "Unselect cell" : "Select cell"}
            aria-pressed={selected}
            onClick={(event) => {
              event.stopPropagation();
              onToggleSelect();
            }}
            style={
              selected
                ? { borderColor: BRAND_PRIMARY, backgroundColor: BRAND_PRIMARY }
                : undefined
            }
            className={`absolute z-20 cursor-pointer items-center justify-center rounded-[4px] border-[1.5px] transition ${
              compact ? "bottom-[3px] right-[3px] h-[13px] w-[13px]" : "bottom-1.5 right-1.5 h-4 w-4"
            } ${
              selected || selectMode
                ? "flex"
                : "hidden group-hover:flex group-focus-within:flex"
            } ${
              selected
                ? "text-white"
                : "border-[#94A3B8] bg-white text-transparent hover:border-[color:var(--brand-primary,#BC8B41)]"
            }`}
          >
            <Check className={compact ? "h-2.5 w-2.5" : "h-3 w-3"} />
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => onCellClick(false)}
          aria-label={`${row.position}, ${dayLabel}: ${filled} of ${need} filled${
            open ? `, ${open} open` : ""
          }`}
          title={ordered
            .map(
              (shift) =>
                `${shortShiftRange(shift.startTime, shift.endTime)} · ${
                  isShiftFilled(shift)
                    ? firstNameById.get(shift.workerId) ?? "Assigned"
                    : "Open"
                }`
            )
            .join("\n")}
          className="flex w-full min-w-0 cursor-pointer flex-col justify-start gap-0.5 px-2 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--brand-primary,#BC8B41)]"
        >
          <span className="flex items-baseline gap-1.5">
            <b
              className="text-[13px] font-bold leading-none"
              style={{ color: LEVEL_TEXT[level] }}
            >
              {filled}/{need}
            </b>
            {hasCallout ? (
              <Phone className="h-3 w-3 self-center text-[#B91C1C]" aria-label="Call-out" />
            ) : null}
            {hasUnpublished ? (
              <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#012352]" title="Unpublished" aria-label="Unpublished" />
            ) : null}
          </span>
          {compact ? (
            <span
              className={`truncate text-[11px] leading-tight ${
                assigned.length ? "text-[#0F172A]" : "font-medium"
              }`}
              style={assigned.length ? undefined : { color: LEVEL_TEXT[level] }}
            >
              {compactName}
            </span>
          ) : (
            <span className="flex min-w-0 flex-col text-[11.5px] leading-[1.3] text-[#0F172A]">
              {visible.map((shift) => {
                const shiftStatus = effectiveShiftStatus(shift);
                const customColor = shiftAccentColor(shift);
                return isShiftFilled(shift) ? (
                  <span key={shift.id} className="inline-flex min-w-0 items-center gap-1 truncate">
                    {customColor ? (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: customColor }}
                        title="Shift color"
                      />
                    ) : null}
                    {highlightUnconfirmed && shiftStatus === "unconfirmed" ? (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#F59E0B]"
                        title="Unconfirmed"
                      />
                    ) : null}
                    <span className="truncate">
                      {firstNameById.get(shift.workerId) ?? "Assigned"}{" "}
                      <i className="not-italic text-[10.5px] text-[#94A3B8]">
                        {shortShiftRange(shift.startTime, shift.endTime)}
                      </i>
                    </span>
                  </span>
                ) : (
                  <span
                    key={shift.id}
                    className="inline-flex min-w-0 items-center gap-1 truncate font-semibold"
                    style={{ color: LEVEL_TEXT[level] }}
                  >
                    {customColor ? (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: customColor }}
                        title="Shift color"
                      />
                    ) : shift.openShift?.state ? (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor:
                            shift.openShift.state === "claimed"
                              ? "#D97706"
                              : shift.openShift.state === "notified"
                                ? "#2563EB"
                                : shift.openShift.state === "draft"
                                  ? "#94A3B8"
                                  : "#DC2626",
                        }}
                        title={`Open shift: ${shift.openShift.state}`}
                      />
                    ) : null}
                    1{" "}
                    {shiftStatus === "callout" || /call[\s-]?out/i.test(shift.notes ?? "")
                      ? "call-out"
                      : shiftStatus === "offered"
                        ? "offered"
                        : shift.openShift?.state === "claimed"
                          ? "claimed"
                          : "open"}{" "}
                    · {shortShiftRange(shift.startTime, shift.endTime)}
                    {shift.openShift?.incentiveLabel ? (
                      <span className="ml-0.5 rounded bg-[#FEF3C7] px-1 text-[9.5px] font-bold text-[#B45309]">
                        {shift.openShift.incentiveLabel}
                      </span>
                    ) : null}
                  </span>
                );
              })}
            </span>
          )}
        </button>
        {!compact && ordered.length > 4 ? (
          <button
            type="button"
            style={{ color: BRAND_SECONDARY }}
            className="cursor-pointer px-2 pb-1 text-left text-[10.5px] font-medium hover:underline"
            aria-expanded={expanded}
            onClick={() => setExpanded((current) => !current)}
          >
            {expanded ? "Show less" : `+${ordered.length - 3} more`}
          </button>
        ) : null}
        {!compact && runs.length ? (
          <span
            className="absolute bottom-1 left-2 right-2 h-1 overflow-hidden rounded-[2px] bg-[#F1F5F9]"
            title={coverageLabel}
            aria-label={coverageLabel}
          >
            {runs.map((run) => (
              <i
                key={`${run.kind}-${run.start}`}
                className="absolute bottom-0 top-0"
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
