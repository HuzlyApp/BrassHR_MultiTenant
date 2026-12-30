"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronRight,
  Clock,
  Lock,
  MapPin,
  MoreHorizontal,
  Pencil,
  PhoneOff,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Smartphone,
  Tag,
  Trash2,
  Unlock,
  User,
  UserMinus,
  X,
} from "lucide-react";
import { formatEastern } from "@/lib/datetime/eastern";
import {
  effectiveShiftStatus,
  formatShiftRepeatDays,
  formatShiftRepeatWeeks,
  shiftIntervalMinutes,
  type EmployeeScheduleEmployee,
  type EmployeeScheduleShift,
  type PositionRequiredCredential,
  type ScheduleWorkerAvailability,
  type ShiftStatus,
} from "@/lib/scheduling/employee-schedule";
import type { ShiftStatusAction } from "@/lib/scheduling/employee-schedule-service";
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
  type RankedWorkerMatch,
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
  availability?: ScheduleWorkerAvailability[];
  siteLabel: string;
  isSmb?: boolean;
  canViewBilling?: boolean;
  canOverrideCredentials?: boolean;
  facilityClientId?: string | null;
  requiredCredentials?: PositionRequiredCredential[];
  requireApprovedCredentials?: boolean;
  availabilityFeedsAutoFill?: boolean;
  busy?: boolean;
  onClose: () => void;
  onAddShift: () => void;
  onEditShift: (shift: EmployeeScheduleShift) => void;
  onAssignWorker: (
    shift: EmployeeScheduleShift,
    workerId: string | null,
    override?: { credentialOverride: boolean; credentialOverrideReason?: string | null },
  ) => Promise<void>;
  onDeleteShift: (shift: EmployeeScheduleShift) => Promise<void>;
  onTransitionStatus?: (
    shift: EmployeeScheduleShift,
    action: ShiftStatusAction,
    reason?: string | null,
  ) => Promise<void>;
  onOpenPostModal?: (shift: EmployeeScheduleShift) => void;
  onOpenNotifyModal?: (shift: EmployeeScheduleShift) => void;
  onOfferShift?: (shift: EmployeeScheduleShift, mode: "top_3" | "team") => Promise<void>;
  onCloseOrReopenOpenShift?: (shift: EmployeeScheduleShift, action: "close" | "reopen") => Promise<void>;
  onReviewClaim?: (claimId: string, decision: "approved" | "declined") => Promise<void>;
  onOpenAppPreview?: (shift: EmployeeScheduleShift) => void;
};

const BRAND_SECONDARY = "var(--brand-secondary,#012352)";
const BRAND_PRIMARY = "var(--brand-primary,#BC8B41)";

function statusBadgeStyle(status: ShiftStatus, filled: boolean): { label: string; className: string } {
  if (status === "callout") {
    return { label: "Call-out", className: "bg-[#FEF2F2] text-[#B91C1C]" };
  }
  if (!filled) {
    if (status === "offered") {
      return { label: "Offered", className: "bg-[#EEF2FF] text-[#4338CA]" };
    }
    return { label: "Open shift", className: "bg-[#FEF2F2] text-[#B91C1C]" };
  }
  if (status === "unconfirmed") {
    return { label: "Unconfirmed", className: "bg-[#FFFBEB] text-[#B45309]" };
  }
  return { label: "Confirmed", className: "bg-[#ECFDF5] text-[#047857]" };
}

function formatPaidHours(shift: EmployeeScheduleShift): string {
  const interval = shiftIntervalMinutes({
    workDate: shift.workDate.slice(0, 10),
    startTime: shift.startTime,
    endTime: shift.endTime,
  });
  if (!interval) return "—";
  const breakMins =
    typeof shift.unpaidBreakMinutes === "number" && Number.isFinite(shift.unpaidBreakMinutes)
      ? Math.max(0, shift.unpaidBreakMinutes)
      : 0;
  const hours = Math.round((Math.max(0, interval.end - interval.start - breakMins) / 60) * 100) / 100;
  return `${hours} h`;
}

export default function ScheduleCellDrawer({
  target,
  employees,
  allShifts,
  offRecords,
  availability = [],
  siteLabel,
  isSmb = false,
  canOverrideCredentials = false,
  facilityClientId = null,
  requiredCredentials = [],
  requireApprovedCredentials = true,
  availabilityFeedsAutoFill = true,
  busy = false,
  onClose,
  onAddShift,
  onEditShift,
  onAssignWorker,
  onDeleteShift,
  onTransitionStatus,
  onOpenPostModal,
  onOpenNotifyModal,
  onOfferShift,
  onCloseOrReopenOpenShift,
  onReviewClaim,
  onOpenAppPreview,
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
  const [calloutOpen, setCalloutOpen] = useState(false);
  const [calloutReason, setCalloutReason] = useState("");
  const [serverMatches, setServerMatches] = useState<RankedWorkerMatch[] | null>(null);
  const [matchMeta, setMatchMeta] = useState<{ positionLabel: string; poolLabel: string } | null>(null);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [matchesError, setMatchesError] = useState<string | null>(null);

  useEffect(() => {
    setActiveId(defaultShiftId);
    setFindOpen(Boolean(target.initialFindOpen));
    setShowAllMatches(false);
    setWhyOpenId(null);
    setMoreOpen(false);
    setCalloutOpen(false);
    setCalloutReason("");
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

  const fallbackMatches = useMemo(() => {
    if (!activeShift || !findOpen) return [];
    return rankWorkersForShift({
      shift: activeShift,
      employees,
      shifts: allShifts,
      offRecords,
      availability,
      isSmb,
      facilityClientId,
      requiredCredentials,
      requireApprovedCredentials,
      availabilityFeedsAutoFill,
    });
  }, [activeShift, findOpen, employees, allShifts, offRecords, availability, isSmb, facilityClientId, requiredCredentials, requireApprovedCredentials, availabilityFeedsAutoFill]);

  useEffect(() => {
    if (!activeShift || !findOpen) {
      setServerMatches(null);
      setMatchMeta(null);
      setMatchesError(null);
      setMatchesLoading(false);
      return;
    }
    let cancelled = false;
    setMatchesLoading(true);
    setMatchesError(null);
    void fetch(`/api/admin/scheduling/eligibility?shiftId=${encodeURIComponent(activeShift.id)}`)
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
          positionLabel?: string;
          poolLabel?: string;
          matches?: Array<
            Omit<RankedWorkerMatch, "employee" | "conflict"> & {
              conflict?: boolean;
              employee: RankedWorkerMatch["employee"];
            }
          >;
        };
        if (!response.ok) throw new Error(data.error || "Failed to rank workers.");
        if (cancelled) return;
        if (!Array.isArray(data.matches)) throw new Error("Failed to rank workers.");
        const mapped = data.matches.map((match) => ({
          ...match,
          conflict: match.conflict
            ? ({
                id: "conflict",
                workerId: match.employee.id,
                workDate: activeShift.workDate,
                startTime: activeShift.startTime,
                endTime: activeShift.endTime,
                title: activeShift.title,
                facilityId: activeShift.facilityId,
                facility: activeShift.facility,
                departmentId: activeShift.departmentId,
                department: activeShift.department,
                ratePerHour: null,
                notes: null,
              } satisfies RankedWorkerMatch["conflict"])
            : null,
        }));
        setServerMatches(mapped as RankedWorkerMatch[]);
        setMatchMeta({
          positionLabel: data.positionLabel || activeShift.title,
          poolLabel: data.poolLabel || (isSmb ? "your team" : "agency pool"),
        });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setServerMatches(null);
        setMatchesError(error instanceof Error ? error.message : "Failed to rank workers.");
      })
      .finally(() => {
        if (!cancelled) setMatchesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeShift, findOpen, isSmb]);

  const rankedMatches = serverMatches ?? fallbackMatches;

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

  const activeStatus = activeShift ? effectiveShiftStatus(activeShift) : "open";
  const activeBadge = activeShift ? statusBadgeStyle(activeStatus, isShiftFilled(activeShift)) : null;
  const calloutWorker =
    activeShift?.calloutBy ? (employeeById.get(activeShift.calloutBy) ?? null) : null;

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
              <h2 className="truncate text-base font-bold leading-snug text-white" style={{ color: "#ffffff" }}>
                {target.position} · {dateLabel}
              </h2>
              <p className="mt-0.5 truncate text-xs text-white">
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

          <div className="mt-3 flex items-center gap-3 text-xs font-semibold text-white">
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
                  {activeBadge ? (
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${activeBadge.className}`}>
                      {activeBadge.label}
                    </span>
                  ) : null}
                  {activeShift.confirmationRequestedAt && activeStatus === "unconfirmed" ? (
                    <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-bold text-[#1D4ED8]">
                      Confirmation requested
                    </span>
                  ) : null}
                  {activeShift.openShift ? (
                    <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-bold capitalize text-[#1D4ED8]">
                      Open: {activeShift.openShift.state}
                    </span>
                  ) : null}
                  {activeShift.openShift?.incentiveLabel ? (
                    <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-bold text-[#B45309]">
                      {activeShift.openShift.incentiveLabel}
                    </span>
                  ) : null}
                  {activeShift.credentialOverride ? (
                    <span
                      title={activeShift.credentialOverrideReason || "Credential override"}
                      className="rounded-full bg-[#FFFBEB] px-2 py-0.5 text-[10.5px] font-bold text-[#B45309]"
                    >
                      Credential override
                    </span>
                  ) : null}
                  {activeShift.repeatRule ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-semibold text-[#475569]">
                      <Clock className="h-3 w-3" aria-hidden />
                      {activeShift.repeatRule}
                    </span>
                  ) : null}
                </div>

                {activeStatus === "callout" ? (
                  <div className="mb-3 flex items-start gap-2 rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#DC2626]" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <div className="font-bold">
                        {calloutWorker ? `${calloutWorker.name} called out` : "Worker called out"}
                      </div>
                      {activeShift.calloutReason ? (
                        <div className="mt-0.5 text-[#7F1D1D]">{activeShift.calloutReason}</div>
                      ) : (
                        <div className="mt-0.5 text-[#7F1D1D]">Replacement needed — worker is excluded from auto-match.</div>
                      )}
                    </div>
                  </div>
                ) : null}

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

                {activeShift.tags && activeShift.tags.length > 0 ? (
                  <div className="mb-3 flex flex-wrap items-center gap-1">
                    {activeShift.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-medium text-[#334155]"
                      >
                        <Tag className="h-2.5 w-2.5 text-[#64748B]" aria-hidden />
                        {tag}
                      </span>
                    ))}
                  </div>
                ) : null}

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

                  {onTransitionStatus && isShiftFilled(activeShift) && activeStatus === "unconfirmed" ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onTransitionStatus(activeShift, "confirm")}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#A7F3D0] bg-[#ECFDF5] px-2.5 text-xs font-semibold text-[#047857] transition hover:bg-[#D1FAE5] disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                      Mark confirmed
                    </button>
                  ) : null}
                  {onTransitionStatus &&
                  isShiftFilled(activeShift) &&
                  activeStatus === "unconfirmed" &&
                  !activeShift.confirmationRequestedAt ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onTransitionStatus(activeShift, "request_confirmation")}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 text-xs font-semibold text-[#1D4ED8] transition hover:bg-[#DBEAFE] disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden />
                      Request confirmation
                    </button>
                  ) : null}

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

                {/* Open-shift workflow action bar */}
                {!isShiftFilled(activeShift) && (onOpenPostModal || onOpenNotifyModal || onOfferShift) ? (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[#F1F5F9] pt-2.5">
                    {onOpenPostModal ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onOpenPostModal(activeShift)}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] border border-[#E2E8F0] bg-[#F8FAFC] px-2 text-[11px] font-semibold text-[#0F172A] hover:bg-[#F1F5F9] disabled:opacity-50"
                      >
                        <Clock className="h-3 w-3 text-[#64748B]" aria-hidden />
                        {activeShift.openShift ? "Pickup settings" : "Post as open shift"}
                      </button>
                    ) : null}
                    {onOpenNotifyModal ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onOpenNotifyModal(activeShift)}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] border border-[#BFDBFE] bg-[#EFF6FF] px-2 text-[11px] font-semibold text-[#1D4ED8] hover:bg-[#DBEAFE] disabled:opacity-50"
                      >
                        <Bell className="h-3 w-3" aria-hidden />
                        Notify eligible
                      </button>
                    ) : null}
                    {onOfferShift ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onOfferShift(activeShift, isSmb ? "team" : "top_3")}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] border border-[#C7D2FE] bg-[#EEF2FF] px-2 text-[11px] font-semibold text-[#4338CA] hover:bg-[#E0E7FF] disabled:opacity-50"
                      >
                        <Send className="h-3 w-3" aria-hidden />
                        {isSmb ? "Offer to team" : "Offer to top 3"}
                      </button>
                    ) : null}
                    {onCloseOrReopenOpenShift && activeShift.openShift ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void onCloseOrReopenOpenShift(
                            activeShift,
                            activeShift.openShift?.state === "filled" || activeShift.openShift?.state === "expired"
                              ? "reopen"
                              : "close",
                          )
                        }
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] border border-[#E2E8F0] bg-white px-2 text-[11px] font-semibold text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-50"
                      >
                        {activeShift.openShift.state === "filled" || activeShift.openShift.state === "expired" ? (
                          <>
                            <Unlock className="h-3 w-3" aria-hidden /> Reopen
                          </>
                        ) : (
                          <>
                            <Lock className="h-3 w-3" aria-hidden /> Close pickup
                          </>
                        )}
                      </button>
                    ) : null}
                  </div>
                ) : null}

                {/* Pending worker claims for this open shift */}
                {activeShift.pendingClaims && activeShift.pendingClaims.length > 0 ? (
                  <div className="mt-2.5 space-y-1.5 rounded-[10px] border border-[#FDE68A] bg-[#FFFBEB] p-2.5">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-[#B45309]">
                      Pending worker claims ({activeShift.pendingClaims.length})
                    </div>
                    {activeShift.pendingClaims.map((claim) => (
                      <div
                        key={claim.id}
                        className="flex items-center justify-between gap-2 rounded-[8px] border border-[#FDE68A] bg-white px-2.5 py-1.5"
                      >
                        <div className="min-w-0">
                          <b className="block truncate text-xs text-[#0F172A]">{claim.workerName}</b>
                          {claim.note ? (
                            <span className="block truncate text-[11px] text-[#64748B]">{claim.note}</span>
                          ) : null}
                        </div>
                        {onReviewClaim ? (
                          <div className="flex shrink-0 gap-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onReviewClaim(claim.id, "approved")}
                              className="h-6 cursor-pointer rounded bg-[#047857] px-2 text-[10.5px] font-semibold text-white hover:brightness-95 disabled:opacity-50"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onReviewClaim(claim.id, "declined")}
                              className="h-6 cursor-pointer rounded border border-[#E2E8F0] bg-white px-2 text-[10.5px] font-semibold text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-50"
                            >
                              Decline
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}

                {/* Active offers summary */}
                {activeShift.activeOffers && activeShift.activeOffers.length > 0 ? (
                  <div className="mt-2 rounded-[8px] border border-[#C7D2FE] bg-[#EEF2FF]/60 px-2.5 py-1.5 text-[11px] text-[#3730A3]">
                    Sent offers: {activeShift.activeOffers.map((o) => `${o.workerName} (${o.status})`).join(", ")}
                  </div>
                ) : null}

                {/* Inline call-out reason form */}
                {calloutOpen && onTransitionStatus && isShiftFilled(activeShift) ? (
                  <div className="mt-2.5 rounded-[10px] border border-[#FECACA] bg-[#FFF5F5] p-2.5">
                    <label className="block text-[11px] font-semibold text-[#991B1B]">
                      Call-out reason (optional)
                    </label>
                    <input
                      type="text"
                      value={calloutReason}
                      onChange={(e) => setCalloutReason(e.target.value)}
                      placeholder="e.g., Sick leave, family emergency"
                      maxLength={240}
                      className="mt-1 h-8 w-full rounded-[7px] border border-[#FECACA] bg-white px-2.5 text-xs text-[#0F172A] outline-none focus:border-[#DC2626]"
                    />
                    <div className="mt-2 flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setCalloutOpen(false);
                          setCalloutReason("");
                        }}
                        className="h-7 cursor-pointer rounded-[6px] border border-[#E2E8F0] bg-white px-2.5 text-xs font-medium text-[#475569] hover:bg-[#F8FAFC]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          await onTransitionStatus(activeShift, "callout", calloutReason.trim() || null);
                          setCalloutOpen(false);
                          setCalloutReason("");
                          setFindOpen(true);
                        }}
                        className="h-7 cursor-pointer rounded-[6px] bg-[#DC2626] px-2.5 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-50"
                      >
                        Confirm call-out &amp; reopen
                      </button>
                    </div>
                  </div>
                ) : null}

                {/* Overflow menu */}
                {moreOpen ? (
                  <div className="mt-2 rounded-[10px] border border-[#E2E8F0] bg-white p-1">
                    {onTransitionStatus && isShiftFilled(activeShift) ? (
                      <>
                        {activeStatus === "unconfirmed" && !activeShift.confirmationRequestedAt ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setMoreOpen(false);
                              void onTransitionStatus(activeShift, "request_confirmation");
                            }}
                            className="flex w-full cursor-pointer items-center gap-2 rounded-[7px] px-2.5 py-2 text-left text-xs font-medium text-[#1D4ED8] hover:bg-[#EFF6FF] disabled:opacity-50"
                          >
                            <Send className="h-3.5 w-3.5" aria-hidden />
                            Request confirmation
                          </button>
                        ) : null}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setMoreOpen(false);
                            setCalloutOpen(true);
                          }}
                          className="flex w-full cursor-pointer items-center gap-2 rounded-[7px] px-2.5 py-2 text-left text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] disabled:opacity-50"
                        >
                          <PhoneOff className="h-3.5 w-3.5" aria-hidden />
                          Record call-out
                        </button>
                      </>
                    ) : null}
                    {onTransitionStatus && activeStatus === "callout" ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setMoreOpen(false);
                          void onTransitionStatus(activeShift, "clear_callout");
                        }}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-[7px] px-2.5 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                        Clear call-out badge
                      </button>
                    ) : null}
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
                    {onOpenAppPreview ? (
                      <button
                        type="button"
                        onClick={() => {
                          setMoreOpen(false);
                          onOpenAppPreview(activeShift);
                        }}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-[7px] px-2.5 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                      >
                        <Smartphone className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                        {isSmb ? "Employee app preview" : "Worker app preview"}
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
                      Paid hours, repeat, notes
                    </span>
                  ) : null}
                </button>

                {detailsOpen ? (
                  <dl className="mt-2.5 grid grid-cols-[96px_1fr] gap-x-3 gap-y-1.5 text-xs">
                    <dt className="text-[#64748B]">Paid hours</dt>
                    <dd className="font-medium text-[#0F172A]">{formatPaidHours(activeShift)}</dd>
                    <dt className="text-[#64748B]">Unpaid break</dt>
                    <dd className="font-medium text-[#0F172A]">
                      {activeShift.unpaidBreakMinutes ? `${activeShift.unpaidBreakMinutes} min` : "None"}
                    </dd>
                    <dt className="text-[#64748B]">Repeat</dt>
                    <dd className="font-medium text-[#0F172A]">
                      {activeShift.repeatRule || "Does not repeat"}
                    </dd>
                    <dt className="text-[#64748B]">Repeat days</dt>
                    <dd className="font-medium text-[#0F172A]">
                      {formatShiftRepeatDays(activeShift.repeatDays)}
                    </dd>
                    <dt className="text-[#64748B]">Repeat horizon</dt>
                    <dd className="font-medium text-[#0F172A]">
                      {formatShiftRepeatWeeks(activeShift.repeatWeeks)}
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
                      {rankedMatches.length} {matchMeta?.positionLabel || positionAbbreviation(activeShift.title)} ·{" "}
                      {matchMeta?.poolLabel || (isSmb ? "your team" : "agency pool")}
                    </span>
                  </div>

                  {matchesError ? (
                    <p className="text-[11px] text-[#B45309]">Live ranking was unavailable, showing the loaded week instead.</p>
                  ) : null}
                  {matchesLoading && visibleMatches.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-4 text-center text-xs text-[#64748B]">
                      Ranking eligible {isSmb ? "employees" : "workers"}…
                    </div>
                  ) : visibleMatches.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-4 text-center text-xs text-[#64748B]">
                      No one is free and qualified.{" "}
                      {rankedMatches.length ? (
                        <>
                          Click <b>Show all ({rankedMatches.length})</b> to see blocked people and why.
                        </>
                      ) : (
                        "Post it as an open shift so anyone eligible can claim it."
                      )}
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
                            {match.requiresOverride ? (
                              canOverrideCredentials ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  title={`Override ${!match.credentialOk ? match.credentialLabel : match.qualificationLabel} & assign`}
                                  onClick={() =>
                                    void onAssignWorker(activeShift, match.employee.id, {
                                      credentialOverride: true,
                                      credentialOverrideReason: !match.credentialOk
                                        ? `Override: ${match.credentialLabel}`
                                        : `Override: ${match.qualificationLabel}`,
                                    })
                                  }
                                  className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-[7px] border border-[#F59E0B] bg-[#FFFBEB] px-2 text-[11px] font-semibold text-[#B45309] transition hover:bg-[#FEF3C7] disabled:opacity-50"
                                >
                                  <ShieldAlert className="h-3 w-3" aria-hidden />
                                  Override
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled
                                  title="Only an Admin can override credential or clearance blocks."
                                  className="inline-flex h-7 shrink-0 cursor-not-allowed items-center gap-1 rounded-[7px] border border-[#E2E8F0] bg-[#F8FAFC] px-2 text-[11px] font-semibold text-[#64748B]"
                                >
                                  <Lock className="h-3 w-3" aria-hidden />
                                  Admin override
                                </button>
                              )
                            ) : (
                              <button
                                type="button"
                                disabled={
                                  busy ||
                                  (match.blocked &&
                                    !(
                                      match.availabilityLabel === "Unavailable" &&
                                      !match.onTimeOff &&
                                      !match.conflict &&
                                      match.credentialOk &&
                                      match.qualificationOk
                                    ))
                                }
                                onClick={() => void onAssignWorker(activeShift, match.employee.id)}
                                style={match.blocked ? undefined : { backgroundColor: BRAND_PRIMARY }}
                                className="inline-flex h-7 shrink-0 cursor-pointer items-center rounded-[7px] px-2.5 text-xs font-semibold text-white transition hover:brightness-95 disabled:cursor-not-allowed disabled:bg-[#CBD5E1]"
                              >
                                {isShiftFilled(activeShift) ? "Reassign" : "Assign"}
                              </button>
                            )}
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
                            <div
                              className={`mt-2 grid gap-1.5 text-[11px] ${isSmb ? "grid-cols-4" : "grid-cols-5"}`}
                            >
                              <div className="rounded-[8px] bg-[#F8FAFC] p-1.5">
                                <div className="text-[9.5px] font-semibold uppercase text-[#64748B]">
                                  {isSmb ? "Training" : "Clearance"}
                                </div>
                                <div
                                  className={`truncate font-bold ${
                                    match.credentialOk && match.qualificationOk ? "text-[#047857]" : "text-[#B91C1C]"
                                  }`}
                                  title={`${match.qualificationLabel}. ${match.credentialLabel}`}
                                >
                                  {match.credentialOk && match.qualificationOk
                                    ? match.requiredCredentials.length
                                      ? `${match.requiredCredentials[0]} ✓`
                                      : "Qualified"
                                    : !match.credentialOk
                                      ? match.credentialLabel
                                      : match.qualificationLabel}
                                </div>
                              </div>
                              <div className="rounded-[8px] bg-[#F8FAFC] p-1.5">
                                <div className="text-[9.5px] font-semibold uppercase text-[#64748B]">
                                  Availability
                                </div>
                                <div
                                  className={`truncate font-bold ${
                                    match.availabilityLabel === "Free" ? "text-[#047857]" : "text-[#B91C1C]"
                                  }`}
                                >
                                  {match.availabilityLabel || (match.conflict ? "Conflict" : "Free")}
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
                                      : (match.projectedHours ?? match.weeklyHours) >= 36
                                        ? "text-[#C2410C]"
                                        : "text-[#047857]"
                                  }`}
                                >
                                  {match.projectedOvertime > 0
                                    ? `+${match.projectedOvertime}h OT`
                                    : (match.projectedHours ?? match.weeklyHours) >= 36
                                      ? `Near · ${match.projectedHours ?? match.weeklyHours}h`
                                      : `${match.projectedHours ?? match.weeklyHours}h week`}
                                </div>
                              </div>
                              {!isSmb ? (
                                <div className="rounded-[8px] bg-[#F8FAFC] p-1.5">
                                  <div className="text-[9.5px] font-semibold uppercase text-[#64748B]">
                                    Distance
                                  </div>
                                  <div
                                    className={`font-bold ${
                                      match.distanceMiles == null
                                        ? "text-[#64748B]"
                                        : match.distanceMiles <= 15
                                          ? "text-[#047857]"
                                          : match.distanceMiles <= 30
                                            ? "text-[#C2410C]"
                                            : "text-[#B91C1C]"
                                    }`}
                                  >
                                    {match.distanceMiles == null ? "—" : `${match.distanceMiles} mi`}
                                  </div>
                                </div>
                              ) : null}
                              <div className="rounded-[8px] bg-[#F8FAFC] p-1.5">
                                <div className="text-[9.5px] font-semibold uppercase text-[#64748B]">
                                  {isSmb ? "Attendance" : "Reliability"}
                                </div>
                                <div
                                  className={`font-bold ${
                                    ((isSmb
                                      ? match.employee.attendanceScore
                                      : match.employee.reliabilityScore) ?? 80) >= 95
                                      ? "text-[#047857]"
                                      : "text-[#C2410C]"
                                  }`}
                                >
                                  {(isSmb ? match.employee.attendanceScore : match.employee.reliabilityScore) ?? 80}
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
                        ? "Show top 3 only"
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
