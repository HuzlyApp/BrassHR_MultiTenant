"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ChevronRight,
  MapPin,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  User,
  UserMinus,
  X,
} from "lucide-react";
import { formatEastern } from "@/lib/datetime/eastern";
import {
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
  rankWorkersForShift,
  workerAvatarColor,
  workerInitials,
  type MatchOffRecord,
} from "@/lib/scheduling/schedule-match";

export type ScheduleCellDrawerTarget = {
  position: string;
  facility: string;
  department: string | null;
  facilityId: string | null;
  departmentId: string | null;
  dateKey: string;
  shifts: EmployeeScheduleShift[];
  initialShiftId?: string;
  initialFindOpen?: boolean;
};

type ScheduleCellDrawerProps = {
  target: ScheduleCellDrawerTarget;
  employees: EmployeeScheduleEmployee[];
  allShifts: EmployeeScheduleShift[];
  offRecords: MatchOffRecord[];
  siteLabel: string;
  busy?: boolean;
  onClose: () => void;
  onAddShift: () => void;
  onEditShift: (shift: EmployeeScheduleShift) => void;
  onAssignWorker: (shift: EmployeeScheduleShift, workerId: string | null) => Promise<void>;
  onDeleteShift: (shift: EmployeeScheduleShift) => Promise<void>;
};

const BRAND_SECONDARY = "var(--brand-secondary,#012352)";
const BRAND_PRIMARY = "var(--brand-primary,#BC8B41)";

function formatPaidHours(shift: EmployeeScheduleShift): string {
  const interval = shiftIntervalMinutes({
    workDate: shift.workDate.slice(0, 10),
    startTime: shift.startTime,
    endTime: shift.endTime,
  });
  if (!interval) return "—";
  const hours = Math.round(((interval.end - interval.start) / 60) * 100) / 100;
  return `${hours} h`;
}

function formatPayRate(rate: number | null): string {
  if (rate == null || !Number.isFinite(rate)) return "—";
  return `$${rate.toFixed(rate % 1 === 0 ? 0 : 2)}/hr`;
}

export default function ScheduleCellDrawer({
  target,
  employees,
  allShifts,
  offRecords,
  siteLabel,
  busy = false,
  onClose,
  onAddShift,
  onEditShift,
  onAssignWorker,
  onDeleteShift,
}: ScheduleCellDrawerProps) {
  const orderedShifts = useMemo(
    () =>
      target.shifts
        .slice()
        .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.id.localeCompare(b.id)),
    [target.shifts]
  );

  const defaultShiftId = useMemo(() => {
    if (target.initialShiftId && orderedShifts.some((s) => s.id === target.initialShiftId)) {
      return target.initialShiftId;
    }
    return (orderedShifts.find((s) => !isShiftFilled(s)) ?? orderedShifts[0])?.id ?? "";
  }, [orderedShifts, target.initialShiftId]);

  const [activeId, setActiveId] = useState(defaultShiftId);
  const [findOpen, setFindOpen] = useState(Boolean(target.initialFindOpen));
  const [showAllMatches, setShowAllMatches] = useState(false);
  const [whyOpenId, setWhyOpenId] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    setActiveId(defaultShiftId);
    setFindOpen(Boolean(target.initialFindOpen));
    setShowAllMatches(false);
    setWhyOpenId(null);
    setMoreOpen(false);
  }, [defaultShiftId, target.initialFindOpen, target.dateKey, target.position]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const activeShift =
    orderedShifts.find((shift) => shift.id === activeId) ?? orderedShifts[0] ?? null;

  const employeeById = useMemo(
    () => new Map(employees.map((employee) => [employee.id, employee])),
    [employees]
  );

  const assignedWorker =
    activeShift && isShiftFilled(activeShift)
      ? employeeById.get(activeShift.workerId) ?? null
      : null;

  const rankedMatches = useMemo(() => {
    if (!activeShift || !findOpen) return [];
    return rankWorkersForShift({
      shift: activeShift,
      employees,
      shifts: allShifts,
      offRecords,
    });
  }, [activeShift, findOpen, employees, allShifts, offRecords]);

  const eligibleMatches = rankedMatches.filter((item) => !item.blocked);
  const visibleMatches = showAllMatches ? rankedMatches : eligibleMatches.slice(0, 3);

  const filledCount = orderedShifts.filter(isShiftFilled).length;
  const needCount = orderedShifts.length;
  const dateLabel = formatEastern(target.dateKey, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const abbr = positionAbbreviation(target.position);
  const badge = positionBadgeTheme(abbr);

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-900/25 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`${target.position} on ${dateLabel}`}
        onClick={(event) => event.stopPropagation()}
        className="flex h-full w-full max-w-[456px] flex-col border-l border-[#E2E8F0] bg-white shadow-2xl"
      >
        {/* Brand-colored drawer header */}
        <div
          className="border-b border-white/10 px-5 pb-3.5 pt-4 text-white"
          style={{
            background: `linear-gradient(135deg, ${BRAND_SECONDARY}, color-mix(in srgb, ${BRAND_SECONDARY} 82%, #000000))`,
          }}
        >
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-base font-bold leading-snug">
                {target.position} · {dateLabel}
              </h2>
              <p className="mt-0.5 truncate text-xs text-white/75">
                {target.facility}
                {target.department ? ` · ${target.department}` : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[8px] bg-white/12 text-white transition hover:bg-white/25"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>

          <div className="mt-3 flex items-center gap-3 text-xs font-semibold text-white/90">
            <span>
              {filledCount} of {needCount} filled
            </span>
            <div className="flex h-1.5 flex-1 max-w-[180px] gap-1">
              {orderedShifts.map((shift) => (
                <i
                  key={shift.id}
                  className="flex-1 rounded-full"
                  style={{
                    backgroundColor: isShiftFilled(shift)
                      ? "#34D399"
                      : "rgba(255,255,255,0.28)",
                  }}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {/* Shift selector pill tabs */}
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {orderedShifts.map((shift) => {
              const filled = isShiftFilled(shift);
              const worker = filled ? employeeById.get(shift.workerId) : null;
              const isSelected = activeShift?.id === shift.id;
              return (
                <button
                  key={shift.id}
                  type="button"
                  onClick={() => {
                    setActiveId(shift.id);
                    setMoreOpen(false);
                    setWhyOpenId(null);
                  }}
                  style={
                    isSelected
                      ? {
                          borderColor: BRAND_PRIMARY,
                          backgroundColor: `color-mix(in srgb, ${BRAND_PRIMARY} 10%, white)`,
                        }
                      : undefined
                  }
                  className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[9px] border px-2.5 text-xs font-semibold transition ${
                    isSelected
                      ? "text-[#0F172A] shadow-xs"
                      : "border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#F8FAFC]"
                  }`}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: filled ? "#10B981" : "#EF4444" }}
                    aria-hidden
                  />
                  <span>{shortShiftRange(shift.startTime, shift.endTime)}</span>
                  {worker ? (
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[9px] font-bold text-white"
                        style={{ backgroundColor: workerAvatarColor(worker.id) }}
                      >
                        {workerInitials(worker.name)}
                      </span>
                      <span>{worker.name.trim().split(/\s+/)[0]}</span>
                    </span>
                  ) : (
                    <span className="text-[#B91C1C]">Open</span>
                  )}
                </button>
              );
            })}
            <button
              type="button"
              onClick={onAddShift}
              style={{ color: BRAND_SECONDARY }}
              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[9px] border border-dashed border-[#CBD5E1] bg-white px-2.5 text-xs font-semibold transition hover:bg-[#F8FAFC]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden />
              Add
            </button>
          </div>

          {!activeShift ? (
            <div className="rounded-xl border border-dashed border-[#E2E8F0] p-6 text-center text-sm text-[#64748B]">
              No shifts in this cell.
            </div>
          ) : (
            <>
              {/* Active shift summary card */}
              <div className="mb-3 rounded-[12px] border border-[#E2E8F0] bg-white p-4">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <b className="text-base font-bold text-[#0F172A]">
                    {shortShiftRange(activeShift.startTime, activeShift.endTime)}
                  </b>
                  <span
                    className="rounded-[5px] px-1.5 py-0.5 text-[10.5px] font-bold"
                    style={{ backgroundColor: badge.bg, color: badge.text }}
                  >
                    {abbr}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      isShiftFilled(activeShift)
                        ? "bg-[#ECFDF5] text-[#047857]"
                        : "bg-[#FEF2F2] text-[#B91C1C]"
                    }`}
                  >
                    {isShiftFilled(activeShift) ? "Filled" : "Open shift"}
                  </span>
                </div>

                {/* Assigned worker or open state */}
                <div className="mb-2.5 flex items-center gap-2.5">
                  {assignedWorker ? (
                    <>
                      <span
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                        style={{ backgroundColor: workerAvatarColor(assignedWorker.id) }}
                      >
                        {workerInitials(assignedWorker.name)}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-[#0F172A]">
                          {assignedWorker.name}
                        </div>
                        <div className="truncate text-xs text-[#64748B]">
                          {assignedWorker.jobRole || "Assigned"}
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-dashed border-[#94A3B8] bg-[#F1F5F9] text-[#64748B]">
                        <User className="h-3.5 w-3.5" aria-hidden />
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#0F172A]">Open shift</div>
                        <div className="text-xs text-[#64748B]">No one assigned · Needs someone</div>
                      </div>
                    </>
                  )}
                </div>

                <div className="mb-3 flex items-center gap-1.5 text-xs text-[#64748B]">
                  <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span className="truncate">
                    {activeShift.facility || `No ${siteLabel.toLowerCase()}`}
                    {activeShift.department ? ` · ${activeShift.department}` : ""}
                  </span>
                </div>

                {/* Primary action row */}
                <div className="flex flex-wrap items-center gap-2">
                  {!isShiftFilled(activeShift) ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setFindOpen((open) => !open)}
                      style={{ backgroundColor: BRAND_PRIMARY }}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-xs font-semibold text-white transition hover:brightness-95 disabled:opacity-50"
                    >
                      <User className="h-3.5 w-3.5" aria-hidden />
                      {findOpen ? "Hide matches" : "Assign someone"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setFindOpen((open) => !open)}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#E2E8F0] bg-white px-3 text-xs font-semibold text-[#0F172A] transition hover:bg-[#F8FAFC] disabled:opacity-50"
                    >
                      <Search className="h-3.5 w-3.5" aria-hidden />
                      {findOpen ? "Hide replacements" : "Find replacement"}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onEditShift(activeShift)}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#E2E8F0] bg-white px-3 text-xs font-semibold text-[#0F172A] transition hover:bg-[#F8FAFC] disabled:opacity-50"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden />
                    Edit Shift
                  </button>

                  <button
                    type="button"
                    onClick={() => setMoreOpen((open) => !open)}
                    aria-expanded={moreOpen}
                    aria-label="More actions"
                    title="More actions"
                    className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] border border-[#E2E8F0] transition ${
                      moreOpen ? "bg-[#F1F5F9] text-[#0F172A]" : "bg-white text-[#64748B] hover:bg-[#F8FAFC]"
                    }`}
                  >
                    <MoreHorizontal className="h-4 w-4" aria-hidden />
                  </button>
                </div>

                {/* Overflow menu */}
                {moreOpen ? (
                  <div className="mt-2 rounded-[10px] border border-[#E2E8F0] bg-white p-1">
                    {isShiftFilled(activeShift) ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setMoreOpen(false);
                          void onAssignWorker(activeShift, null);
                        }}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-[7px] px-2.5 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50"
                      >
                        <UserMinus className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                        Unassign (move to open shift)
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setMoreOpen(false);
                        void onDeleteShift(activeShift);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-[7px] px-2.5 py-2 text-left text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      Delete Shift
                    </button>
                  </div>
                ) : null}

                {/* Progressive disclosure: Shift details */}
                <button
                  type="button"
                  aria-expanded={detailsOpen}
                  onClick={() => setDetailsOpen((open) => !open)}
                  className="mt-3 flex w-full cursor-pointer flex-wrap items-center gap-1.5 border-t border-[#F1F5F9] pt-2.5 text-left text-xs font-semibold text-[#0F172A]"
                >
                  <ChevronRight
                    className={`h-3.5 w-3.5 text-[#64748B] transition-transform ${detailsOpen ? "rotate-90" : ""}`}
                    aria-hidden
                  />
                  <span>Shift details</span>
                  {!detailsOpen ? (
                    <span className="ml-auto font-normal text-[#94A3B8]">
                      Paid hours, pay rate, notes
                    </span>
                  ) : null}
                </button>

                {detailsOpen ? (
                  <dl className="mt-2.5 grid grid-cols-[96px_1fr] gap-x-3 gap-y-1.5 text-xs">
                    <dt className="text-[#64748B]">Paid hours</dt>
                    <dd className="font-medium text-[#0F172A]">{formatPaidHours(activeShift)}</dd>
                    <dt className="text-[#64748B]">Pay rate</dt>
                    <dd className="font-medium text-[#0F172A]">
                      {formatPayRate(activeShift.ratePerHour)}
                    </dd>
                    <dt className="text-[#64748B]">Notes</dt>
                    <dd className="whitespace-pre-wrap text-[#334155]">
                      {activeShift.notes?.trim() || "None"}
                    </dd>
                  </dl>
                ) : null}
              </div>

              {/* Ranked match / replacement list (prototype rep5) */}
              {findOpen ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-[#0F172A]">
                      {isShiftFilled(activeShift) ? "Best replacements" : "Best matches"}
                    </h3>
                    <span className="text-xs text-[#64748B]">
                      {eligibleMatches.length} free of {rankedMatches.length}
                    </span>
                  </div>

                  {visibleMatches.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-4 text-center text-xs text-[#64748B]">
                      No employees are free without conflicts. Click{" "}
                      <b>Show all ({rankedMatches.length})</b> to inspect conflicts or time off.
                    </div>
                  ) : (
                    visibleMatches.map((match, index) => {
                      const whyOpen = whyOpenId === match.employee.id;
                      const bestFit = index === 0 && !match.blocked && match.roleMatches;
                      return (
                        <div
                          key={match.employee.id}
                          className={`rounded-[12px] border border-[#E2E8F0] bg-white p-2.5 ${
                            match.blocked ? "bg-[#F8FAFC] opacity-75" : ""
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                              style={{ backgroundColor: workerAvatarColor(match.employee.id) }}
                            >
                              {workerInitials(match.employee.name)}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-[13px] font-bold text-[#0F172A]">
                                  {match.employee.name}
                                </span>
                                {bestFit ? (
                                  <span className="shrink-0 rounded-[6px] bg-[#ECFDF5] px-1.5 py-0.5 text-[10px] font-bold text-[#047857]">
                                    Best fit
                                  </span>
                                ) : null}
                              </div>
                              <div
                                className={`truncate text-[11.5px] ${
                                  match.blocked ? "font-medium text-[#B91C1C]" : "text-[#64748B]"
                                }`}
                              >
                                {match.summaryLine}
                              </div>
                            </div>
                            <span
                              title="Match score"
                              className={`shrink-0 rounded-[8px] px-2 py-1 text-xs font-bold ${
                                match.blocked
                                  ? "bg-[#F1F5F9] text-[#64748B]"
                                  : "bg-[#ECFDF5] text-[#047857]"
                              }`}
                            >
                              {match.score}
                            </span>
                            <button
                              type="button"
                              disabled={busy || match.blocked}
                              onClick={() => void onAssignWorker(activeShift, match.employee.id)}
                              style={match.blocked ? undefined : { backgroundColor: BRAND_PRIMARY }}
                              className="inline-flex h-7 shrink-0 cursor-pointer items-center rounded-[7px] px-2.5 text-xs font-semibold text-white transition hover:brightness-95 disabled:cursor-not-allowed disabled:bg-[#CBD5E1]"
                            >
                              {isShiftFilled(activeShift) ? "Reassign" : "Assign"}
                            </button>
                          </div>

                          <button
                            type="button"
                            aria-expanded={whyOpen}
                            onClick={() =>
                              setWhyOpenId((cur) =>
                                cur === match.employee.id ? null : match.employee.id
                              )
                            }
                            style={{ color: BRAND_SECONDARY }}
                            className="ml-10 mt-1 cursor-pointer text-[11.5px] font-semibold hover:underline"
                          >
                            {whyOpen ? "Hide details" : "Why this match"}
                          </button>

                          {whyOpen ? (
                            <div className="mt-2 grid grid-cols-3 gap-1.5 text-[11px]">
                              <div className="rounded-[8px] bg-[#F8FAFC] p-1.5">
                                <div className="text-[9.5px] font-semibold uppercase text-[#64748B]">
                                  Role
                                </div>
                                <div
                                  className={`font-bold ${
                                    match.roleMatches ? "text-[#047857]" : "text-[#C2410C]"
                                  }`}
                                >
                                  {match.roleMatches ? "Matched" : match.employee.jobRole || "Other"}
                                </div>
                              </div>
                              <div className="rounded-[8px] bg-[#F8FAFC] p-1.5">
                                <div className="text-[9.5px] font-semibold uppercase text-[#64748B]">
                                  Availability
                                </div>
                                <div
                                  className={`truncate font-bold ${
                                    match.blocked ? "text-[#B91C1C]" : "text-[#047857]"
                                  }`}
                                >
                                  {match.onTimeOff
                                    ? match.timeOffLabel || "Time off"
                                    : match.conflict
                                      ? "Conflict"
                                      : "Free"}
                                </div>
                              </div>
                              <div className="rounded-[8px] bg-[#F8FAFC] p-1.5">
                                <div className="text-[9.5px] font-semibold uppercase text-[#64748B]">
                                  Overtime
                                </div>
                                <div
                                  className={`font-bold ${
                                    match.projectedOvertime > 0
                                      ? "text-[#B91C1C]"
                                      : match.weeklyHours >= 36
                                        ? "text-[#C2410C]"
                                        : "text-[#047857]"
                                  }`}
                                >
                                  {match.projectedOvertime > 0
                                    ? `+${match.projectedOvertime}h OT`
                                    : `${match.weeklyHours}h week`}
                                </div>
                              </div>
                            </div>
                          ) : null}
                        </div>
                      );
                    })
                  )}

                  {rankedMatches.length > visibleMatches.length || showAllMatches ? (
                    <button
                      type="button"
                      onClick={() => setShowAllMatches((all) => !all)}
                      style={{ color: BRAND_SECONDARY }}
                      className="mx-auto block cursor-pointer py-1 text-xs font-semibold hover:underline"
                    >
                      {showAllMatches
                        ? "Show top matches only"
                        : `Show all (${rankedMatches.length})`}
                    </button>
                  ) : null}
                </div>
              ) : !isShiftFilled(activeShift) ? (
                <div
                  className="flex items-center gap-2 rounded-[10px] px-3 py-2.5 text-xs text-[#334155]"
                  style={{
                    backgroundColor: `color-mix(in srgb, ${BRAND_SECONDARY} 6%, white)`,
                  }}
                >
                  <User className="h-4 w-4 shrink-0" style={{ color: BRAND_SECONDARY }} aria-hidden />
                  <span>
                    Click <b>Assign someone</b> above to see ranked matches by role, availability,
                    and overtime.
                  </span>
                </div>
              ) : null}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
