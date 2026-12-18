"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { MapPin, Search } from "lucide-react";
import { formatEastern } from "@/lib/datetime/eastern";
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
import {
  positionBadgeTheme,
  workerAvatarColor,
  workerInitials,
} from "@/lib/scheduling/schedule-match";

const BRAND_PRIMARY = "var(--brand-primary,#BC8B41)";

type FacilityItem = {
  id: string;
  name: string;
  clientId: string | null;
};

type ClientItem = {
  id: string;
  name: string;
};

type ScheduleSearchModalProps = {
  isSmb: boolean;
  sitePluralLabel: string;
  employees: EmployeeScheduleEmployee[];
  facilities: FacilityItem[];
  clients: ClientItem[];
  shifts: EmployeeScheduleShift[];
  onClose: () => void;
  onSelectWorker: (workerId: string) => void;
  onSelectFacility: (facilityId: string) => void;
  onSelectShift: (shift: EmployeeScheduleShift) => void;
};

type SearchActionItem =
  | { kind: "worker"; id: string; employee: EmployeeScheduleEmployee }
  | { kind: "facility"; id: string; facility: FacilityItem }
  | { kind: "shift"; id: string; shift: EmployeeScheduleShift };

function matchesAllTokens(haystack: string, tokens: string[]): boolean {
  const normalized = haystack.toLowerCase();
  return tokens.every((token) => normalized.includes(token));
}

function shiftStatusDisplay(shift: EmployeeScheduleShift): { label: string; tokens: string } {
  const status = effectiveShiftStatus(shift);
  if (status === "callout") return { label: "Call-out", tokens: "callout call-out open" };
  if (!isShiftFilled(shift)) {
    return status === "offered"
      ? { label: "Offered", tokens: "offered open" }
      : { label: "Open", tokens: "open unfilled" };
  }
  if (status === "unconfirmed") return { label: "Unconfirmed", tokens: "unconfirmed" };
  return { label: "Confirmed", tokens: "confirmed filled" };
}

export default function ScheduleSearchModal({
  isSmb,
  sitePluralLabel,
  employees,
  facilities,
  clients,
  shifts,
  onClose,
  onSelectWorker,
  onSelectFacility,
  onSelectShift,
}: ScheduleSearchModalProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const clientNameById = useMemo(
    () => new Map(clients.map((client) => [client.id, client.name])),
    [clients],
  );

  const employeeById = useMemo(
    () => new Map(employees.map((employee) => [employee.id, employee])),
    [employees],
  );

  const hoursByEmployee = useMemo(() => {
    const minutes = new Map<string, number>();
    for (const shift of shifts) {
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
      const net = Math.max(0, interval.end - interval.start - breakMins);
      minutes.set(shift.workerId, (minutes.get(shift.workerId) ?? 0) + net);
    }
    return minutes;
  }, [shifts]);

  const tokens = useMemo(
    () =>
      query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean),
    [query],
  );

  const matchedWorkers = useMemo(() => {
    if (tokens.length === 0) return [];
    return employees
      .filter((employee) =>
        matchesAllTokens(
          [
            employee.name,
            employee.jobRole,
            positionAbbreviation(employee.jobRole),
            employee.location,
            employee.client,
          ]
            .filter(Boolean)
            .join(" "),
          tokens,
        ),
      )
      .slice(0, 6);
  }, [employees, tokens]);

  const matchedFacilities = useMemo(() => {
    if (tokens.length === 0) return [];
    return facilities
      .filter((facility) => {
        const clientName = facility.clientId ? clientNameById.get(facility.clientId) : "";
        return matchesAllTokens(
          [facility.name, isSmb ? "work site" : clientName].filter(Boolean).join(" "),
          tokens,
        );
      })
      .slice(0, 6);
  }, [facilities, clientNameById, isSmb, tokens]);

  const matchedShiftsAll = useMemo(() => {
    if (tokens.length === 0) return [];
    return shifts
      .filter((shift) => {
        const dateKey = shift.workDate.slice(0, 10);
        const weekdayShort = formatEastern(dateKey, { weekday: "short" });
        const weekdayLong = formatEastern(dateKey, { weekday: "long" });
        const monthDay = formatEastern(dateKey, { month: "short", day: "numeric" });
        const workerName = isShiftFilled(shift)
          ? employeeById.get(shift.workerId)?.name ?? "Assigned"
          : "";
        const statusInfo = shiftStatusDisplay(shift);
        return matchesAllTokens(
          [
            shift.title,
            positionAbbreviation(shift.title),
            dateKey,
            weekdayShort,
            weekdayLong,
            monthDay,
            shortShiftRange(shift.startTime, shift.endTime),
            shift.facility,
            shift.department,
            workerName,
            statusInfo.tokens,
            ...(shift.tags ?? []),
          ]
            .filter(Boolean)
            .join(" "),
          tokens,
        );
      })
      .sort((a, b) => a.workDate.localeCompare(b.workDate) || a.startTime.localeCompare(b.startTime));
  }, [shifts, employeeById, tokens]);

  const matchedShifts = useMemo(() => matchedShiftsAll.slice(0, 12), [matchedShiftsAll]);

  const flatActions = useMemo<SearchActionItem[]>(
    () => [
      ...matchedWorkers.map((employee): SearchActionItem => ({ kind: "worker", id: `w:${employee.id}`, employee })),
      ...matchedFacilities.map((facility): SearchActionItem => ({ kind: "facility", id: `f:${facility.id}`, facility })),
      ...matchedShifts.map((shift): SearchActionItem => ({ kind: "shift", id: `s:${shift.id}`, shift })),
    ],
    [matchedWorkers, matchedFacilities, matchedShifts],
  );

  const boundedActiveIndex =
    flatActions.length > 0 ? Math.min(activeIndex, flatActions.length - 1) : 0;

  const activateItem = (item: SearchActionItem) => {
    if (item.kind === "worker") {
      onSelectWorker(item.employee.id);
    } else if (item.kind === "facility") {
      onSelectFacility(item.facility.id);
    } else {
      onSelectShift(item.shift);
    }
    onClose();
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/35 px-4 pt-[11vh] backdrop-blur-[1.5px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search schedule"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-[580px] overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl"
      >
        {/* Top search input */}
        <div className="flex items-center gap-2.5 border-b border-[#E2E8F0] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[#64748B]" aria-hidden />
          <input
            ref={inputRef}
            type="search"
            aria-label="Search workers, shifts, locations"
            placeholder={`Search workers, shifts, ${sitePluralLabel.toLowerCase()}…`}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                if (flatActions.length > 0) {
                  event.preventDefault();
                  setActiveIndex((idx) => (idx + 1) % flatActions.length);
                }
              } else if (event.key === "ArrowUp") {
                if (flatActions.length > 0) {
                  event.preventDefault();
                  setActiveIndex((idx) => (idx - 1 + flatActions.length) % flatActions.length);
                }
              } else if (event.key === "Enter") {
                const chosen = flatActions[boundedActiveIndex];
                if (chosen) {
                  event.preventDefault();
                  activateItem(chosen);
                }
              }
            }}
            className="min-w-0 flex-1 bg-transparent text-sm text-[#0F172A] outline-none placeholder:text-[#94A3B8]"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="cursor-pointer rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
          >
            ESC
          </button>
        </div>

        {/* Results body */}
        <div className="max-h-[60vh] overflow-y-auto px-2 py-2.5">
          {tokens.length === 0 ? (
            <p className="px-3 py-4 text-xs text-[#64748B]">
              Try a name, a position like <b>RN</b>, a {isSmb ? "work site" : "location"}, or words like{" "}
              <b>open fri</b>.
            </p>
          ) : flatActions.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-[#64748B]">
              No matching workers, {sitePluralLabel.toLowerCase()}, or shifts found for &ldquo;{query.trim()}&rdquo;.
            </p>
          ) : (
            <div className="space-y-3">
              {matchedWorkers.length > 0 ? (
                <section aria-label="Workers results">
                  <div className="px-3 pb-1 text-[10.5px] font-bold uppercase tracking-wider text-[#94A3B8]">
                    Workers
                  </div>
                  <div className="space-y-0.5">
                    {matchedWorkers.map((employee, index) => {
                      const currentIdx = index;
                      const isActive = currentIdx === boundedActiveIndex;
                      const hrs = Math.round(((hoursByEmployee.get(employee.id) ?? 0) / 60) * 10) / 10;
                      const abbr = employee.jobRole ? positionAbbreviation(employee.jobRole) : "";
                      return (
                        <button
                          key={employee.id}
                          type="button"
                          onMouseEnter={() => setActiveIndex(currentIdx)}
                          onClick={() =>
                            activateItem({ kind: "worker", id: `w:${employee.id}`, employee })
                          }
                          style={
                            isActive
                              ? { backgroundColor: `color-mix(in srgb, ${BRAND_PRIMARY} 10%, white)` }
                              : undefined
                          }
                          className="flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-3 py-2 text-left transition"
                        >
                          <span
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                            style={{ backgroundColor: workerAvatarColor(employee.id) }}
                          >
                            {workerInitials(employee.name)}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[#0F172A]">
                            {employee.name}
                          </span>
                          <span className="shrink-0 text-[11.5px] text-[#64748B]">
                            {[abbr || employee.jobRole, `${hrs}h this week`].filter(Boolean).join(" · ")}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {matchedFacilities.length > 0 ? (
                <section aria-label={`${sitePluralLabel} results`}>
                  <div className="px-3 pb-1 text-[10.5px] font-bold uppercase tracking-wider text-[#94A3B8]">
                    {sitePluralLabel}
                  </div>
                  <div className="space-y-0.5">
                    {matchedFacilities.map((facility, index) => {
                      const currentIdx = matchedWorkers.length + index;
                      const isActive = currentIdx === boundedActiveIndex;
                      const clientLabel = isSmb
                        ? "Work site"
                        : facility.clientId
                          ? clientNameById.get(facility.clientId) ?? ""
                          : "";
                      return (
                        <button
                          key={facility.id}
                          type="button"
                          onMouseEnter={() => setActiveIndex(currentIdx)}
                          onClick={() =>
                            activateItem({ kind: "facility", id: `f:${facility.id}`, facility })
                          }
                          style={
                            isActive
                              ? { backgroundColor: `color-mix(in srgb, ${BRAND_PRIMARY} 10%, white)` }
                              : undefined
                          }
                          className="flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-3 py-2 text-left transition"
                        >
                          <MapPin className="h-4 w-4 shrink-0 text-[#475569]" aria-hidden />
                          <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[#0F172A]">
                            {facility.name}
                          </span>
                          {clientLabel ? (
                            <span className="shrink-0 text-[11.5px] text-[#64748B]">
                              {clientLabel}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {matchedShifts.length > 0 ? (
                <section aria-label="Shifts results">
                  <div className="px-3 pb-1 text-[10.5px] font-bold uppercase tracking-wider text-[#94A3B8]">
                    Shifts · {matchedShiftsAll.length}
                  </div>
                  <div className="space-y-0.5">
                    {matchedShifts.map((shift, index) => {
                      const currentIdx = matchedWorkers.length + matchedFacilities.length + index;
                      const isActive = currentIdx === boundedActiveIndex;
                      const abbr = positionAbbreviation(shift.title);
                      const badge = positionBadgeTheme(abbr);
                      const dateKey = shift.workDate.slice(0, 10);
                      const dateLabel = formatEastern(dateKey, {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                      });
                      const workerName = isShiftFilled(shift)
                        ? employeeById.get(shift.workerId)?.name ?? "Assigned"
                        : "Open shift";
                      const statusInfo = shiftStatusDisplay(shift);
                      return (
                        <button
                          key={shift.id}
                          type="button"
                          onMouseEnter={() => setActiveIndex(currentIdx)}
                          onClick={() =>
                            activateItem({ kind: "shift", id: `s:${shift.id}`, shift })
                          }
                          style={
                            isActive
                              ? { backgroundColor: `color-mix(in srgb, ${BRAND_PRIMARY} 10%, white)` }
                              : undefined
                          }
                          className="flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-3 py-2 text-left transition"
                        >
                          <span
                            className="shrink-0 rounded-[5px] px-1.5 py-0.5 text-[10px] font-bold"
                            style={{ backgroundColor: badge.bg, color: badge.text }}
                          >
                            {abbr}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[#0F172A]">
                            {dateLabel} · {shortShiftRange(shift.startTime, shift.endTime)}
                          </span>
                          <span className="shrink-0 truncate max-w-[260px] text-[11.5px] text-[#64748B]">
                            {[workerName, shift.facility || null, statusInfo.label]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
