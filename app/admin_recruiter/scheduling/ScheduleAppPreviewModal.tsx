"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Bell,
  CalendarDays,
  Check,
  Clock,
  MapPin,
  RotateCcw,
  ShieldCheck,
  User,
  Wifi,
  X,
} from "lucide-react";
import type { OffRecord } from "@/app/api/admin/scheduling/who-is-off/route";
import { formatEastern } from "@/lib/datetime/eastern";
import {
  effectiveShiftStatus,
  shiftIntervalMinutes,
  type EmployeeScheduleEmployee,
  type EmployeeScheduleShift,
  type PositionRequiredCredential,
  type ScheduleWorkerAvailability,
} from "@/lib/scheduling/employee-schedule";
import { AVAILABILITY_BANDS, defaultAvailabilityDays } from "@/lib/scheduling/schedule-availability";
import { isShiftFilled, shortShiftRange } from "@/lib/scheduling/schedule-coverage";
import {
  positionBadgeTheme,
  rankWorkersForShift,
  workerAvatarColor,
  workerInitials,
} from "@/lib/scheduling/schedule-match";

type PreviewTab = "open" | "shifts" | "availability" | "profile";

type SimulatedClaimState = "pending" | "confirmed";

type OpenShiftGroup = {
  key: string;
  lead: EmployeeScheduleShift;
  shifts: EmployeeScheduleShift[];
  slotsLeft: number;
  eligible: boolean;
  ineligibleReason: string | null;
  realClaimStatus: "pending" | "approved" | null;
};

const TAB_TITLES: Record<PreviewTab, string> = {
  open: "Open shifts",
  shifts: "My shifts",
  availability: "Availability",
  profile: "Profile",
};

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const BAND_SHORT: Record<(typeof AVAILABILITY_BANDS)[number], string> = {
  morning: "Morning (6a–12p)",
  afternoon: "Afternoon (12p–6p)",
  evening: "Evening (6p–12a)",
  overnight: "Overnight (12a–6a)",
};

function formatShiftHours(shift: EmployeeScheduleShift): string {
  const interval = shiftIntervalMinutes({
    workDate: shift.workDate.slice(0, 10),
    startTime: shift.startTime,
    endTime: shift.endTime,
  });
  if (!interval) return "";
  const breakMins =
    typeof shift.unpaidBreakMinutes === "number" && Number.isFinite(shift.unpaidBreakMinutes)
      ? Math.max(0, shift.unpaidBreakMinutes)
      : 0;
  const hrs = Math.round((Math.max(0, interval.end - interval.start - breakMins) / 60) * 10) / 10;
  return `${hrs} h`;
}

function formatCardDate(workDate: string): string {
  return formatEastern(workDate.slice(0, 10), {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function formatDeadline(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return formatEastern(date, { weekday: "short", hour: "numeric", minute: "2-digit" });
}

function openGroupKey(shift: EmployeeScheduleShift): string {
  if (shift.openShift?.groupId) return shift.openShift.groupId;
  return [
    shift.workDate.slice(0, 10),
    shift.facilityId ?? "",
    shift.departmentId ?? "",
    shift.title.trim().toLowerCase(),
    shift.startTime,
    shift.endTime,
  ].join("|");
}

export function ScheduleAppPreviewModal({
  isSmb,
  employees,
  shifts,
  offRecords = [],
  availability = [],
  facilities = [],
  clients = [],
  requiredCredentials = [],
  highlightShiftId = null,
  workerId,
  onWorkerChange,
  onClose,
}: {
  isSmb: boolean;
  employees: EmployeeScheduleEmployee[];
  shifts: EmployeeScheduleShift[];
  offRecords?: OffRecord[];
  availability?: ScheduleWorkerAvailability[];
  facilities?: Array<{ id: string; name: string; clientId: string | null }>;
  clients?: Array<{ id: string; name: string }>;
  requiredCredentials?: PositionRequiredCredential[];
  highlightShiftId?: string | null;
  workerId: string;
  onWorkerChange: (id: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<PreviewTab>("open");
  const [pushDismissed, setPushDismissed] = useState(false);
  const [simulatedClaims, setSimulatedClaims] = useState<Record<string, SimulatedClaimState>>({});
  const [simulatedConfirmedIds, setSimulatedConfirmedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const selectedEmployee = useMemo(
    () => employees.find((item) => item.id === workerId) ?? employees[0] ?? null,
    [employees, workerId],
  );
  const activeWorkerId = selectedEmployee?.id ?? workerId;

  const facilityClientMap = useMemo(
    () => new Map(facilities.map((facility) => [facility.id, facility.clientId])),
    [facilities],
  );
  const clientNameMap = useMemo(
    () => new Map(clients.map((client) => [client.id, client.name])),
    [clients],
  );

  const clientNameForShift = (shift: EmployeeScheduleShift): string | null => {
    if (isSmb || !shift.facilityId) return null;
    const clientId = facilityClientMap.get(shift.facilityId);
    return clientId ? clientNameMap.get(clientId) ?? null : null;
  };

  // Build grouped open-shift cards for the active worker (matching prototype phoneHtml).
  const { openCards, hiddenOpenCount } = useMemo(() => {
    if (!selectedEmployee) return { openCards: [] as OpenShiftGroup[], hiddenOpenCount: 0 };

    const grouped = new Map<string, EmployeeScheduleShift[]>();
    let hiddenUnposted = 0;

    for (const shift of shifts) {
      if (isShiftFilled(shift)) continue;
      if (effectiveShiftStatus(shift) === "callout") continue;
      const meta = shift.openShift;
      if (!meta) {
        hiddenUnposted += 1;
        continue;
      }
      const workerClaim = shift.pendingClaims?.find(
        (claim) => claim.workerId === activeWorkerId && claim.status !== "declined" && claim.status !== "withdrawn",
      );
      if ((meta.state === "draft" || meta.state === "expired") && !workerClaim) continue;
      const key = openGroupKey(shift);
      grouped.set(key, [...(grouped.get(key) ?? []), shift]);
    }

    const visible: OpenShiftGroup[] = [];
    let ineligibleHidden = 0;

    for (const [key, groupShifts] of grouped.entries()) {
      const lead = groupShifts.find((item) => !isShiftFilled(item)) ?? groupShifts[0];
      const realPending = groupShifts.some((item) =>
        item.pendingClaims?.some((claim) => claim.workerId === activeWorkerId && claim.status === "pending"),
      );
      const realApproved = groupShifts.some((item) =>
        item.pendingClaims?.some((claim) => claim.workerId === activeWorkerId && claim.status === "approved"),
      );

      const clientId = lead.facilityId ? facilityClientMap.get(lead.facilityId) ?? null : null;
      const match = rankWorkersForShift({
        shift: lead,
        employees: [selectedEmployee],
        shifts,
        offRecords,
        availability,
        isSmb,
        facilityClientId: clientId,
        requiredCredentials,
      })[0];

      const eligible = Boolean(match && !match.blocked && match.roleMatches);
      const hasClaim = realPending || realApproved || Boolean(simulatedClaims[`${activeWorkerId}:${key}`]);

      if (!eligible && !hasClaim && lead.id !== highlightShiftId) {
        ineligibleHidden += 1;
        continue;
      }

      visible.push({
        key,
        lead,
        shifts: groupShifts,
        slotsLeft: groupShifts.filter((item) => !isShiftFilled(item)).length,
        eligible,
        ineligibleReason: match && !eligible ? match.summaryLine : null,
        realClaimStatus: realApproved ? "approved" : realPending ? "pending" : null,
      });
    }

    visible.sort((left, right) => {
      const leftHl = highlightShiftId && left.shifts.some((s) => s.id === highlightShiftId) ? 1 : 0;
      const rightHl = highlightShiftId && right.shifts.some((s) => s.id === highlightShiftId) ? 1 : 0;
      if (leftHl !== rightHl) return rightHl - leftHl;
      return (
        left.lead.workDate.localeCompare(right.lead.workDate) ||
        left.lead.startTime.localeCompare(right.lead.startTime)
      );
    });

    return { openCards: visible, hiddenOpenCount: hiddenUnposted + ineligibleHidden };
  }, [
    activeWorkerId,
    availability,
    facilityClientMap,
    highlightShiftId,
    isSmb,
    offRecords,
    requiredCredentials,
    selectedEmployee,
    shifts,
    simulatedClaims,
  ]);

  const pushShift = useMemo(() => {
    if (highlightShiftId) {
      const found = shifts.find((shift) => shift.id === highlightShiftId);
      if (found && !isShiftFilled(found)) return found;
    }
    return openCards[0]?.lead ?? null;
  }, [highlightShiftId, openCards, shifts]);

  const myShifts = useMemo(() => {
    const direct = shifts.filter(
      (shift) =>
        shift.workerId === activeWorkerId ||
        shift.activeOffers?.some((offer) => offer.workerId === activeWorkerId && offer.status === "sent"),
    );
    const simulatedPickedUp = openCards
      .filter((card) => simulatedClaims[`${activeWorkerId}:${card.key}`] === "confirmed")
      .map((card) => card.lead);

    const merged = [...direct];
    for (const extra of simulatedPickedUp) {
      if (!merged.some((item) => item.id === extra.id)) merged.push(extra);
    }

    return merged.sort(
      (left, right) =>
        left.workDate.localeCompare(right.workDate) || left.startTime.localeCompare(right.startTime),
    );
  }, [activeWorkerId, openCards, shifts, simulatedClaims]);

  const workerOffRecords = useMemo(() => {
    if (!selectedEmployee) return [];
    const ids = new Set([selectedEmployee.id, selectedEmployee.profileId].filter(Boolean));
    return offRecords.filter((record) => ids.has(record.workerId));
  }, [offRecords, selectedEmployee]);

  const workerAvailability = useMemo(
    () => availability.find((item) => item.workerId === activeWorkerId) ?? null,
    [availability, activeWorkerId],
  );

  const hasSimulatedActivity =
    Object.keys(simulatedClaims).length > 0 || Object.keys(simulatedConfirmedIds).length > 0;

  const handleSimulatedClaim = (card: OpenShiftGroup) => {
    const stateKey = `${activeWorkerId}:${card.key}`;
    const rule = card.lead.openShift?.pickupRule ?? "approval";
    setSimulatedClaims((current) => ({
      ...current,
      [stateKey]: rule === "auto_confirm" ? "confirmed" : "pending",
    }));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-2.5 bg-slate-900/50 p-3 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isSmb ? "Employee app preview" : "Worker app preview"}
        onClick={(event) => event.stopPropagation()}
        className="relative flex h-[min(740px,calc(100vh-76px))] w-full max-w-[376px] flex-col overflow-hidden rounded-[44px] border-[10px] border-[#0B1220] bg-[#F1F5F9] shadow-[0_30px_60px_rgba(15,23,42,0.38)]"
      >
        {/* iOS-style status bar + Dynamic Island notch */}
        <div className="relative flex shrink-0 items-center justify-between bg-[color:var(--brand-secondary,#012352)] px-6 pb-2 pt-3 text-[11px] font-bold text-white">
          <span>9:41</span>
          <span
            aria-hidden
            className="absolute left-1/2 top-2 h-4 w-24 -translate-x-1/2 rounded-full bg-[#0B1220]"
          />
          <span className="inline-flex items-center gap-1.5">
            <span>5G</span>
            <Wifi className="h-3 w-3" aria-hidden />
            <span className="inline-flex h-2.5 w-4 items-center rounded-[3px] border border-white/80 p-[1px]">
              <i className="block h-full w-full rounded-[1px] bg-white" />
            </span>
          </span>
        </div>

        {/* Navy top bar + optional push notification banner */}
        <div className="shrink-0 bg-[color:var(--brand-secondary,#012352)] pb-3">
          {!pushDismissed && pushShift ? (
            <div className="mx-3 mb-2.5 flex items-start gap-2.5 rounded-[14px] bg-white px-3 py-2.5 text-[#0F172A] shadow-lg">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[color:var(--brand-secondary,#012352)] text-sm font-extrabold text-white">
                B
              </span>
              <button
                type="button"
                onClick={() => setTab("open")}
                className="min-w-0 flex-1 cursor-pointer text-left"
              >
                <div className="flex items-center gap-1 text-[11px] font-bold text-[#0F172A]">
                  <span>BrassHR</span>
                  <span className="text-[#94A3B8]">·</span>
                  <span className="font-medium text-[#64748B]">now</span>
                </div>
                <p className="mt-0.5 text-[11.5px] leading-snug text-[#334155]">
                  New open {pushShift.title} shift · {formatCardDate(pushShift.workDate)}{" "}
                  {shortShiftRange(pushShift.startTime, pushShift.endTime)} at{" "}
                  {pushShift.facility || (isSmb ? "Work site" : "Location")}
                  {pushShift.openShift?.incentiveAmount
                    ? ` · +$${pushShift.openShift.incentiveAmount}/h`
                    : ""}
                </p>
              </button>
              <button
                type="button"
                onClick={() => setPushDismissed(true)}
                aria-label="Dismiss notification"
                className="cursor-pointer rounded p-0.5 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#475569]"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-2 px-4 pt-0.5 text-white">
            <div className="min-w-0">
              <span className="block text-[11px] font-medium text-white/75">
                {isSmb ? "Employee app" : "Worker app"}
              </span>
              <h2 className="truncate text-[17px] font-bold leading-tight text-white">
                {TAB_TITLES[tab]}
              </h2>
            </div>

            <select
              aria-label={isSmb ? "Preview employee" : "Preview worker"}
              value={activeWorkerId}
              onChange={(event) => {
                onWorkerChange(event.target.value);
                setPushDismissed(false);
              }}
              className="max-w-[148px] cursor-pointer truncate rounded-[8px] border border-white/25 bg-white/15 px-2.5 py-1.5 text-xs font-semibold text-white outline-none transition hover:bg-white/20"
            >
              {employees.map((employee) => (
                <option key={employee.id} value={employee.id} className="bg-white text-[#0F172A]">
                  {employee.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Scrollable screen body */}
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
          {tab === "open" ? (
            <>
              {openCards.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-[14px] border border-dashed border-[#CBD5E1] bg-white px-5 py-10 text-center">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#EFF6FF] text-[#155DFC]">
                    <Bell className="h-5 w-5" aria-hidden />
                  </span>
                  <b className="mt-3 text-sm font-bold text-[#0F172A]">No open shifts right now</b>
                  <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                    We&apos;ll alert {selectedEmployee?.name.split(" ")[0] || "you"} when an open
                    shift matches credentials and availability.
                  </p>
                </div>
              ) : (
                openCards.map((card) => {
                  const { lead } = card;
                  const meta = lead.openShift;
                  const clientName = clientNameForShift(lead);
                  const simulated = simulatedClaims[`${activeWorkerId}:${card.key}`];
                  const effectiveClaim =
                    card.realClaimStatus === "approved" || simulated === "confirmed"
                      ? "confirmed"
                      : card.realClaimStatus === "pending" || simulated === "pending"
                        ? "pending"
                        : null;
                  const incentive = meta?.incentiveAmount ?? 0;
                  const hourlyPay =
                    lead.ratePerHour != null ? lead.ratePerHour + incentive : null;
                  const deadlineText = formatDeadline(meta?.claimDeadline);
                  const pickupRule = meta?.pickupRule ?? "approval";
                  const duration = formatShiftHours(lead);

                  return (
                    <article
                      key={card.key}
                      className="rounded-[14px] border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.05)]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <b className="text-[14px] font-bold text-[#0F172A]">
                          {formatCardDate(lead.workDate)}
                        </b>
                        <span className="shrink-0 rounded-full bg-[#EFF6FF] px-2.5 py-0.5 text-[11px] font-bold text-[#1D4ED8]">
                          {shortShiftRange(lead.startTime, lead.endTime)}
                        </span>
                      </div>

                      <p className="mt-1 text-xs leading-snug text-[#64748B]">
                        {lead.title} · {lead.facility || (isSmb ? "Work site" : "No location")}
                        {clientName ? ` · ${clientName}` : ""}
                      </p>

                      {(hourlyPay != null || incentive > 0 || meta?.incentiveLabel || duration) ? (
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                          {hourlyPay != null ? (
                            <b className="text-[14px] font-extrabold text-[#0F172A]">
                              ${hourlyPay}/h
                            </b>
                          ) : null}
                          {incentive > 0 || meta?.incentiveLabel ? (
                            <span className="rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-bold text-[#047857]">
                              {meta?.incentiveLabel || `+$${incentive} incentive`}
                            </span>
                          ) : null}
                          {duration ? <span className="text-[#64748B]">{duration}</span> : null}
                        </div>
                      ) : null}

                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span
                          className={`rounded-full px-2 py-0.5 font-semibold ${
                            pickupRule === "auto_confirm"
                              ? "bg-[#ECFDF5] text-[#047857]"
                              : "bg-[#FEF3C7] text-[#92400E]"
                          }`}
                        >
                          {pickupRule === "auto_confirm" ? "Instant confirm" : "Manager approval"}
                        </span>
                        {deadlineText ? (
                          <span className="text-[#64748B]">Closes {deadlineText}</span>
                        ) : null}
                        <span className="text-[#64748B]">
                          {card.slotsLeft} slot{card.slotsLeft === 1 ? "" : "s"} left
                        </span>
                      </div>

                      {!card.eligible && card.ineligibleReason ? (
                        <div className="mt-2 rounded-[8px] bg-[#FEF2F2] px-2.5 py-1.5 text-[11px] font-medium text-[#B91C1C]">
                          Not eligible: {card.ineligibleReason}
                        </div>
                      ) : null}

                      <div className="mt-3">
                        {effectiveClaim === "confirmed" ? (
                          <div className="flex w-full items-center justify-center gap-1.5 rounded-[10px] bg-[#ECFDF5] py-2 text-xs font-bold text-[#047857]">
                            <Check className="h-3.5 w-3.5" aria-hidden />
                            Confirmed · it&apos;s on your schedule
                          </div>
                        ) : effectiveClaim === "pending" ? (
                          <div className="flex w-full items-center justify-center gap-1.5 rounded-[10px] bg-[#FDF6E7] py-2 text-xs font-bold text-[#7A5719]">
                            <Clock className="h-3.5 w-3.5" aria-hidden />
                            Claim sent · waiting for approval
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={!card.eligible}
                            onClick={() => handleSimulatedClaim(card)}
                            className="flex h-9 w-full cursor-pointer items-center justify-center rounded-[10px] bg-[#155DFC] text-xs font-bold text-white shadow-xs transition hover:bg-[#0F4FD8] disabled:cursor-not-allowed disabled:bg-[#CBD5E1]"
                          >
                            Claim shift
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })
              )}

              {hiddenOpenCount > 0 ? (
                <p className="px-1 text-center text-[11px] text-[#64748B]">
                  {hiddenOpenCount} other open shift{hiddenOpenCount === 1 ? "" : "s"} hidden
                  (unposted or outside {selectedEmployee?.name.split(" ")[0] || "worker"}&apos;s
                  eligibility)
                </p>
              ) : null}
            </>
          ) : null}

          {tab === "shifts" ? (
            <>
              {myShifts.length === 0 && workerOffRecords.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-[14px] border border-dashed border-[#CBD5E1] bg-white px-5 py-10 text-center">
                  <CalendarDays className="h-6 w-6 text-[#94A3B8]" aria-hidden />
                  <b className="mt-2.5 text-sm font-bold text-[#0F172A]">No shifts in this range</b>
                  <p className="mt-1 text-xs text-[#64748B]">
                    Check the Open tab to pick up available shifts.
                  </p>
                </div>
              ) : (
                <>
                  {myShifts.map((shift) => {
                    const isSimPickedUp = openCards.some(
                      (card) =>
                        card.lead.id === shift.id &&
                        simulatedClaims[`${activeWorkerId}:${card.key}`] === "confirmed",
                    );
                    const isSimConfirmed = Boolean(simulatedConfirmedIds[shift.id]) || isSimPickedUp;
                    const status = isSimConfirmed ? "confirmed" : effectiveShiftStatus(shift);
                    const isOffer =
                      shift.workerId !== activeWorkerId &&
                      shift.activeOffers?.some(
                        (offer) => offer.workerId === activeWorkerId && offer.status === "sent",
                      );
                    const clientName = clientNameForShift(shift);
                    const abbr = shift.title.slice(0, 3).toUpperCase();
                    const badgeTheme = positionBadgeTheme(abbr);

                    return (
                      <article
                        key={shift.id}
                        className={`rounded-[14px] border bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.05)] ${
                          isOffer
                            ? "border-[#ECD9B0] bg-[#FDF6E7]"
                            : status === "callout"
                              ? "border-[#FECACA]"
                              : "border-[#E2E8F0]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <b className="text-[13.5px] font-bold text-[#0F172A]">
                            {formatCardDate(shift.workDate)}
                          </b>
                          <span className="rounded-full bg-[#EFF6FF] px-2.5 py-0.5 text-[11px] font-bold text-[#1D4ED8]">
                            {shortShiftRange(shift.startTime, shift.endTime)}
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-1.5 text-xs text-[#475569]">
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                            style={{ backgroundColor: badgeTheme.bg, color: badgeTheme.text }}
                          >
                            {shift.title}
                          </span>
                          <span className="truncate">
                            {shift.facility || (isSmb ? "Work site" : "No location")}
                            {clientName ? ` · ${clientName}` : ""}
                          </span>
                        </div>
                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              status === "confirmed"
                                ? "bg-[#ECFDF5] text-[#047857]"
                                : status === "callout"
                                  ? "bg-[#FEF2F2] text-[#B91C1C]"
                                  : isOffer || status === "offered"
                                    ? "bg-[#FEF3C7] text-[#92400E]"
                                    : "bg-[#FFFBEB] text-[#B45309]"
                            }`}
                          >
                            {isOffer
                              ? "Direct offer"
                              : status === "confirmed"
                                ? "Confirmed"
                                : status === "callout"
                                  ? "Call-out"
                                  : "Unconfirmed"}
                          </span>

                          {(status === "unconfirmed" || isOffer) && !isSimConfirmed ? (
                            <button
                              type="button"
                              onClick={() =>
                                setSimulatedConfirmedIds((cur) => ({ ...cur, [shift.id]: true }))
                              }
                              className="cursor-pointer rounded-[8px] bg-[#155DFC] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#0F4FD8]"
                            >
                              {isOffer ? "Accept offer" : "Confirm shift"}
                            </button>
                          ) : null}
                        </div>
                      </article>
                    );
                  })}

                  {workerOffRecords.map((off) => (
                    <div
                      key={off.id}
                      className="rounded-[12px] border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs"
                    >
                      <b className="block text-[#92400E]">{off.offType || "Approved time off"}</b>
                      <span className="text-[#B45309]">
                        {off.startDate.slice(0, 10) === off.endDate.slice(0, 10)
                          ? formatCardDate(off.startDate)
                          : `${formatCardDate(off.startDate)} – ${formatCardDate(off.endDate)}`}
                      </span>
                    </div>
                  ))}
                </>
              )}
            </>
          ) : null}

          {tab === "availability" ? (
            <div className="space-y-2.5">
              <div className="rounded-[14px] border border-[#E2E8F0] bg-white p-3.5">
                <div className="flex items-center justify-between">
                  <b className="text-xs uppercase tracking-wide text-[#64748B]">Weekly target</b>
                  <span className="text-sm font-bold text-[#0F172A]">
                    Max {workerAvailability?.maxHoursPerWeek ?? selectedEmployee?.maxHoursPerWeek ?? 40}h / week
                  </span>
                </div>
              </div>

              <div className="rounded-[14px] border border-[#E2E8F0] bg-white p-3.5">
                <b className="mb-2 block text-xs uppercase tracking-wide text-[#64748B]">
                  Weekly availability
                </b>
                <div className="space-y-1.5">
                  {WEEKDAY_ORDER.map((weekday, idx) => {
                    const days = workerAvailability?.days ?? defaultAvailabilityDays();
                    const day = days.find((item) => item.weekday === weekday);
                    const activeBands = AVAILABILITY_BANDS.filter((band) =>
                      day ? day[band] : band !== "overnight",
                    );
                    return (
                      <div
                        key={weekday}
                        className="flex items-center justify-between gap-2 border-t border-[#F1F5F9] pt-1.5 text-xs first:border-t-0 first:pt-0"
                      >
                        <b className="w-10 text-[#0F172A]">{WEEKDAY_SHORT[idx]}</b>
                        <span className="truncate text-right text-[#475569]">
                          {activeBands.length === 0
                            ? "Unavailable"
                            : activeBands.length >= 3 && !activeBands.includes("overnight")
                              ? "Day · Eve (6a–12a)"
                              : activeBands.length === 4
                                ? "All day (24h)"
                                : activeBands.map((b) => BAND_SHORT[b].split(" ")[0]).join(", ")}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {workerAvailability?.unavailableDates?.length ? (
                <div className="rounded-[14px] border border-[#E2E8F0] bg-white p-3.5">
                  <b className="mb-1.5 block text-xs uppercase tracking-wide text-[#64748B]">
                    One-off unavailable dates
                  </b>
                  <div className="flex flex-wrap gap-1.5">
                    {workerAvailability.unavailableDates.map((dateStr) => (
                      <span
                        key={dateStr}
                        className="rounded-full bg-[#FEF2F2] px-2.5 py-0.5 text-[11px] font-semibold text-[#B91C1C]"
                      >
                        {formatCardDate(dateStr)}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === "profile" && selectedEmployee ? (
            <div className="space-y-2.5">
              <div className="flex items-center gap-3 rounded-[14px] border border-[#E2E8F0] bg-white p-3.5">
                <span
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
                  style={{ backgroundColor: workerAvatarColor(selectedEmployee.id) }}
                >
                  {workerInitials(selectedEmployee.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <b className="block truncate text-sm font-bold text-[#0F172A]">
                    {selectedEmployee.name}
                  </b>
                  <span className="block truncate text-xs text-[#64748B]">
                    {selectedEmployee.primaryPosition || selectedEmployee.jobRole}
                  </span>
                </div>
                {typeof (isSmb ? selectedEmployee.attendanceScore : selectedEmployee.reliabilityScore) ===
                "number" ? (
                  <span className="rounded-full bg-[#ECFDF5] px-2.5 py-1 text-xs font-bold text-[#047857]">
                    {isSmb ? selectedEmployee.attendanceScore : selectedEmployee.reliabilityScore}%{" "}
                    {isSmb ? "attendance" : "reliability"}
                  </span>
                ) : null}
              </div>

              <div className="rounded-[14px] border border-[#E2E8F0] bg-white p-3.5">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#64748B]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#047857]" aria-hidden />
                  <span>{isSmb ? "Skills & clearances" : "Credentials"}</span>
                </div>
                {selectedEmployee.credentials?.approvedNames.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedEmployee.credentials.approvedNames.map((name) => (
                      <span
                        key={name}
                        className="rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-semibold text-[#047857]"
                      >
                        ✓ {name}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[#64748B]">No approved credentials recorded.</p>
                )}
                {selectedEmployee.credentials?.expiredNames.length ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {selectedEmployee.credentials.expiredNames.map((name) => (
                      <span
                        key={name}
                        className="rounded-full bg-[#FEF2F2] px-2.5 py-0.5 text-[11px] font-semibold text-[#B91C1C]"
                      >
                        Expired: {name}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="rounded-[14px] border border-[#E2E8F0] bg-white p-3.5">
                <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#64748B]">
                  <MapPin className="h-3.5 w-3.5" aria-hidden />
                  <span>{isSmb ? "Work sites" : "Cleared clients & locations"}</span>
                </div>
                <p className="text-xs text-[#475569]">
                  {selectedEmployee.qualifications
                    ? `${
                        isSmb
                          ? selectedEmployee.qualifications.clearedFacilityIds.length
                          : selectedEmployee.qualifications.clearedClientIds.length
                      } cleared`
                    : selectedEmployee.location || "All assigned locations"}
                </p>
              </div>
            </div>
          ) : null}
        </div>

        {/* Bottom app tab bar */}
        <nav
          aria-label="Worker app navigation"
          className="grid h-14 shrink-0 grid-cols-4 border-t border-[#E2E8F0] bg-white"
        >
          {(
            [
              { id: "open", label: "Open", icon: Bell, badge: openCards.length },
              { id: "shifts", label: "My shifts", icon: CalendarDays, badge: myShifts.length },
              { id: "availability", label: "Availability", icon: Clock, badge: 0 },
              { id: "profile", label: "Profile", icon: User, badge: 0 },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative flex cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
                  active ? "text-[#155DFC]" : "text-[#64748B] hover:text-[#0F172A]"
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden />
                <span>{item.label}</span>
                {item.badge > 0 ? (
                  <span className="absolute right-4 top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#155DFC] px-1 text-[9.5px] font-bold text-white">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Preview footer controls below phone bezel */}
      <div
        onClick={(event) => event.stopPropagation()}
        className="flex flex-wrap items-center justify-center gap-2"
      >
        <span className="rounded-full bg-[#0B1220]/85 px-3 py-1 text-[11px] font-medium text-white/90">
          Simulated preview · no changes saved
        </span>
        {hasSimulatedActivity ? (
          <button
            type="button"
            onClick={() => {
              setSimulatedClaims({});
              setSimulatedConfirmedIds({});
            }}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/25 bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
          >
            <RotateCcw className="h-3 w-3" aria-hidden />
            Reset
          </button>
        ) : null}
        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer rounded-lg bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0F172A] shadow-md transition hover:bg-[#F8FAFC]"
        >
          Close preview
        </button>
      </div>
    </div>
  );
}
