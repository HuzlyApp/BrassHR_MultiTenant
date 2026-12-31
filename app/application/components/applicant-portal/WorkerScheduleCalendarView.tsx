"use client";

import { withTenant } from "@/lib/tenant/with-tenant";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  CalendarOff,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  LayoutGrid,
  List,
  MessageSquare,
  Palmtree,
  PhoneOff,
  Plane,
  Repeat,
  TreePine,
} from "lucide-react";
import {
  addEasternDays,
  easternDateString,
  easternTimeString,
  getEasternParts,
  startOfEasternDay,
} from "@/lib/datetime/eastern";
import { useApplicantPortal } from "./ApplicantPortalProvider";
import { useOptionalApplicantPortalUi } from "./ApplicantPortalUiContext";
import { getFirstName } from "./worker-dashboard-utils";
import {
  WORKER_PORTAL_PAGE_PAD_CLASS,
  WORKER_SCHEDULE_CARD_CLASS,
  WORKER_SCHEDULE_SUBTITLE_CLASS,
  WORKER_SCHEDULE_SUBTITLE_STYLE,
  WORKER_SCHEDULE_TITLE_CLASS,
  WORKER_SCHEDULE_TITLE_STYLE,
  WORKER_SECTION_TITLE_STYLE,
} from "./worker-schedule-typography";
import type {
  WorkerMonthSchedulePayload,
  WorkerScheduleEvent,
  WorkerScheduleEventKind,
  WorkerScheduleTimeOffItem,
} from "@/lib/applicant-portal/load-worker-month-schedule";
import type { WorkerOfferCard, WorkerOpenShiftCard } from "@/lib/scheduling/open-shifts-service";
import { WorkerAvailabilityPanel } from "./WorkerAvailabilityPanel";
import { WorkerOpenShiftsTab } from "./WorkerOpenShiftsTab";
import {
  WorkerCalloutModal,
  WorkerSwapDropModal,
  WorkerTimeOffModal,
} from "./WorkerScheduleModals";
import {
  WorkerTimeOffTab,
  type WorkerApprovedTimeOffRow,
  type WorkerTimeOffRequestRow,
} from "./WorkerTimeOffTab";

type ScheduleMainTab = "shifts" | "open" | "avail" | "timeoff";
type CalendarLayout = "month" | "week" | "list";

type DayCell = {
  date: string;
  dayNumber: number;
  inMonth: boolean;
  isToday: boolean;
  events: WorkerScheduleEvent[];
};

type EventTheme = {
  bg: string;
  text: string;
  border: string;
  legend: string;
  dot: string;
};

/** Past / completed work shifts */
const WORKED_THEME: EventTheme = {
  bg: "#FFF7ED",
  text: "#9A3412",
  border: "#FED7AA",
  legend: "#F97316",
  dot: "#F97316",
};

/** Future scheduled work shifts */
const UPCOMING_WORK_THEME: EventTheme = {
  bg: "#F5F3FF",
  text: "#5B21B6",
  border: "#DDD6FE",
  legend: "#8B5CF6",
  dot: "#8B5CF6",
};

/** PTO, vacation, travel, absent, late */
const ABSENCE_THEME: EventTheme = {
  bg: "#EFF6FF",
  text: "#1E40AF",
  border: "#BFDBFE",
  legend: "#3B82F6",
  dot: "#3B82F6",
};

const HOLIDAY_THEME: EventTheme = {
  bg: "#ECFDF5",
  text: "#047857",
  border: "#A7F3D0",
  legend: "#10B981",
  dot: "#10B981",
};

const CALLOUT_THEME: EventTheme = {
  bg: "#FEF2F2",
  text: "#B91C1C",
  border: "#FECACA",
  legend: "#EF4444",
  dot: "#EF4444",
};

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function isAbsenceKind(kind: WorkerScheduleEventKind): boolean {
  return kind === "pto" || kind === "vacation" || kind === "travel";
}

function isWorkedShift(event: WorkerScheduleEvent, todayDate: string, nowTime: string): boolean {
  if (event.workDate < todayDate) return true;
  if (event.workDate > todayDate) return false;
  return event.endTime < nowTime;
}

function themeForEvent(
  event: WorkerScheduleEvent,
  todayDate: string,
  nowTime: string
): EventTheme {
  if (event.status === "callout") return CALLOUT_THEME;
  if (event.kind === "holiday") return HOLIDAY_THEME;
  if (isAbsenceKind(event.kind)) return ABSENCE_THEME;
  return isWorkedShift(event, todayDate, nowTime) ? WORKED_THEME : UPCOMING_WORK_THEME;
}

function monthBounds(year: number, month: number): { start: string; end: string } {
  const start = easternDateString(startOfEasternDay(new Date(Date.UTC(year, month - 1, 1, 12))));
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const end = easternDateString(startOfEasternDay(new Date(Date.UTC(year, month - 1, lastDay, 12))));
  return { start, end };
}

function weekBoundsForDate(anchorIso: string): { start: string; end: string; dates: string[] } {
  const [y, m, d] = anchorIso.split("-").map(Number);
  const anchorUtc = new Date(Date.UTC(y, m - 1, d, 12));
  const dow = anchorUtc.getUTCDay();
  const sun = addEasternDays(startOfEasternDay(anchorUtc), -dow);
  const dates: string[] = [];
  for (let i = 0; i < 7; i += 1) {
    dates.push(easternDateString(addEasternDays(sun, i)));
  }
  return { start: dates[0], end: dates[6], dates };
}

function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const cursor = new Date(Date.UTC(y, m - 1 + delta, 1, 12));
  return `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, "0")}`;
}

function buildMonthOptions(reference: Date, span = 24): Array<{ value: string; label: string }> {
  const parts = getEasternParts(reference);
  const options: Array<{ value: string; label: string }> = [];
  for (let offset = -8; offset < span - 8; offset += 1) {
    const cursor = new Date(Date.UTC(parts.year, parts.month - 1 + offset, 1, 12));
    const y = cursor.getUTCFullYear();
    const m = cursor.getUTCMonth() + 1;
    const label = new Intl.DateTimeFormat("en-US", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(cursor);
    options.push({ value: `${y}-${String(m).padStart(2, "0")}`, label });
  }
  return options;
}

function formatNextShiftDate(workDate: string): string {
  const [year, month, day] = workDate.split("-").map(Number);
  const noonUtc = new Date(Date.UTC(year, month - 1, day, 12));
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(noonUtc);
}

function formatListDate(workDate: string): { primary: string; weekday: string } {
  const [year, month, day] = workDate.split("-").map(Number);
  const noonUtc = new Date(Date.UTC(year, month - 1, day, 12));
  return {
    primary: new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(noonUtc),
    weekday: new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      timeZone: "UTC",
    }).format(noonUtc),
  };
}

function shiftPaidHours(event: WorkerScheduleEvent): number {
  const toMin = (v: string) => {
    const [h, m] = v.slice(0, 5).split(":").map(Number);
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  };
  const s = toMin(event.startTime);
  let e = toMin(event.endTime);
  if (e <= s) e += 24 * 60;
  return Math.round(((e - s) / 60) * 100) / 100;
}

function statusPillForShift(event: WorkerScheduleEvent): { label: string; className: string } {
  if (event.status === "callout") {
    return { label: "Called out", className: "bg-[#FEF2F2] text-[#B91C1C]" };
  }
  if (event.swapDropRequest?.status === "pending") {
    return {
      label: event.swapDropRequest.kind === "swap" ? "Swap requested" : "Drop requested",
      className: "bg-[#FEF3C7] text-[#92400E]",
    };
  }
  if (event.swapDropRequest?.status === "approved") {
    return {
      label: event.swapDropRequest.kind === "swap" ? "Swap approved" : "Drop approved",
      className: "bg-[color:color-mix(in_srgb,var(--brand-primary)_9%,white)] text-[color:var(--brand-primary)]",
    };
  }
  if (event.clientApprovalStatus === "pending") {
    return { label: "Pending client approval", className: "bg-[#FEF3C7] text-[#92400E]" };
  }
  if (event.status === "unconfirmed") {
    return {
      label: event.confirmationRequestedAt ? "Confirmation requested" : "Unconfirmed",
      className: "bg-[#FEF3C7] text-[#92400E]",
    };
  }
  return { label: "Confirmed", className: "bg-[#ECFDF5] text-[#047857]" };
}

function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function EventGlyph({ kind, color }: { kind: WorkerScheduleEventKind; color: string }) {
  if (kind === "travel") return <Plane className="h-3 w-3 shrink-0" style={{ color }} strokeWidth={2.25} />;
  if (kind === "vacation") return <Palmtree className="h-3 w-3 shrink-0" style={{ color }} strokeWidth={2.25} />;
  if (kind === "holiday") return <TreePine className="h-3 w-3 shrink-0" style={{ color }} strokeWidth={2.25} />;
  if (kind === "pto") return <Palmtree className="h-3 w-3 shrink-0" style={{ color }} strokeWidth={2.25} />;
  return <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden />;
}

type Props = {
  userName: string;
  tenant?: string | null;
  initialTimeOff?: boolean;
  initialRequest?: boolean;
};

export function WorkerScheduleCalendarView({ userName, tenant, initialTimeOff, initialRequest }: Props) {
  const { authHeaders } = useApplicantPortal();
  const portalUi = useOptionalApplicantPortalUi();
  const todayParts = getEasternParts(new Date());
  const todayDate = easternDateString(new Date());
  const nowTime = easternTimeString(new Date());

  const [mainTab, setMainTab] = useState<ScheduleMainTab>(initialTimeOff ? "timeoff" : "shifts");
  const [visitedAvailability, setVisitedAvailability] = useState(false);
  const [monthKey, setMonthKey] = useState(
    () => `${todayParts.year}-${String(todayParts.month).padStart(2, "0")}`
  );
  const [layout, setLayout] = useState<CalendarLayout>("month");
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [weekAnchorDate, setWeekAnchorDate] = useState<string>(todayDate);

  const [events, setEvents] = useState<WorkerScheduleEvent[]>([]);
  const [nextShift, setNextShift] = useState<WorkerMonthSchedulePayload["nextShift"]>(null);
  const [edition, setEdition] = useState<"smb" | "staffing">("smb");
  const [monthTimeOff, setMonthTimeOff] = useState<WorkerScheduleTimeOffItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [calendarFailed, setCalendarFailed] = useState(false);
  const [openFailed, setOpenFailed] = useState(false);
  const [requestsFailed, setRequestsFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const refreshCalendar = () => setRevision(value => value + 1);
  const [error, setError] = useState<{ tab: ScheduleMainTab; message: string } | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  // Open shifts & offers state
  const [openShifts, setOpenShifts] = useState<WorkerOpenShiftCard[]>([]);
  const [offers, setOffers] = useState<WorkerOfferCard[]>([]);
  const [openLoading, setOpenLoading] = useState(false);
  const [openBusyId, setOpenBusyId] = useState<string | null>(null);

  // Time-off requests & approved leave state
  const [timeOffRequests, setTimeOffRequests] = useState<WorkerTimeOffRequestRow[]>([]);
  const [approvedTimeOff, setApprovedTimeOff] = useState<WorkerApprovedTimeOffRow[]>([]);
  const [timeOffLoading, setTimeOffLoading] = useState(false);

  // Modals
  const [calloutShift, setCalloutShift] = useState<WorkerScheduleEvent | null>(null);
  const [swapDropShift, setSwapDropShift] = useState<WorkerScheduleEvent | null>(null);
  const [timeOffModalOpen, setTimeOffModalOpen] = useState(Boolean(initialTimeOff && initialRequest));

  const monthOptions = useMemo(() => buildMonthOptions(new Date()), []);
  const [year, month] = useMemo(() => {
    const [y, m] = monthKey.split("-").map(Number);
    return [y, m] as const;
  }, [monthKey]);

  const weekInfo = useMemo(() => weekBoundsForDate(weekAnchorDate), [weekAnchorDate]);
  const bounds = layout === "week" ? weekInfo : monthBounds(year, month);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 4500);
  }, []);

  const loadSchedule = useCallback(async (signal: AbortSignal) => {
    setLoading(true);
    setCalendarFailed(false);
    try {
      const headers = await authHeaders();
      if (!headers) throw new Error("You need to sign in again.");

      const qs = new URLSearchParams({ start: bounds.start, end: bounds.end });
      const res = await fetch(`/api/applicant-portal/schedule?${qs.toString()}`, {
        headers,
        signal,
        cache: "no-store",
      });
      const payload = (await res.json().catch(() => ({}))) as WorkerMonthSchedulePayload & {
        error?: string;
      };
      if (!res.ok) throw new Error(payload.error || "Could not load schedule.");

      if (signal.aborted) return;
      setEvents(payload.events ?? []);
      setNextShift(payload.nextShift ?? null);
      if (payload.edition) setEdition(payload.edition);
      setMonthTimeOff(payload.timeOff ?? []);
    } catch {
      if (signal.aborted) return;
      setEvents([]);
      setMonthTimeOff([]);
      setNextShift(null);
      setCalendarFailed(true);
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [authHeaders, bounds.end, bounds.start]);

  const loadOpenShifts = useCallback(async () => {
    setOpenLoading(true);
    setOpenFailed(false);
    try {
      const headers = await authHeaders();
      if (!headers) throw new Error("Sign in required");
      const res = await fetch("/api/applicant-portal/schedule/open-shifts", {
        headers,
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        edition?: "smb" | "staffing";
        openShifts?: WorkerOpenShiftCard[];
        offers?: WorkerOfferCard[];
      };
      if (!res.ok) throw new Error("Request failed");
      if (json.edition) setEdition(json.edition);
      setOpenShifts(json.openShifts ?? []);
      setOffers(json.offers ?? []);
    } catch {
      setOpenFailed(true);
    } finally {
      setOpenLoading(false);
    }
  }, [authHeaders]);

  const loadRequests = useCallback(async () => {
    setTimeOffLoading(true);
    setRequestsFailed(false);
    try {
      const headers = await authHeaders();
      if (!headers) throw new Error("Sign in required");
      const res = await fetch("/api/applicant-portal/schedule/requests", {
        headers,
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        timeOffRequests?: WorkerTimeOffRequestRow[];
        approvedTimeOff?: WorkerApprovedTimeOffRow[];
      };
      if (!res.ok) throw new Error("Request failed");
      setTimeOffRequests(json.timeOffRequests ?? []);
      setApprovedTimeOff(json.approvedTimeOff ?? []);
    } catch {
      setRequestsFailed(true);
    } finally {
      setTimeOffLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    const controller = new AbortController();
    void loadSchedule(controller.signal);
    return () => controller.abort();
  }, [loadSchedule, revision]);

  useEffect(() => {
    void loadOpenShifts();
    void loadRequests();
  }, [loadOpenShifts, loadRequests]);

  function changeMonth(key: string) {
    setMonthKey(key);
    setSelectedDate(null);
  }

  const eventsByDate = useMemo(() => {
    const map = new Map<string, WorkerScheduleEvent[]>();
    for (const event of events) {
      const list = map.get(event.workDate) ?? [];
      list.push(event);
      map.set(event.workDate, list);
    }
    return map;
  }, [events]);

  const calendarDays = useMemo(() => {
    const firstOfMonth = startOfEasternDay(new Date(Date.UTC(year, month - 1, 1, 12)));
    const firstWeekday = new Date(Date.UTC(year, month - 1, 1, 12)).getUTCDay();
    const start = addEasternDays(firstOfMonth, -firstWeekday);
    const days: DayCell[] = [];

    for (let i = 0; i < 42; i += 1) {
      const date = addEasternDays(start, i);
      const dateKey = easternDateString(date);
      const parts = getEasternParts(date);
      days.push({
        date: dateKey,
        dayNumber: parts.day,
        inMonth: parts.month === month && parts.year === year,
        isToday: dateKey === todayDate,
        events: eventsByDate.get(dateKey) ?? [],
      });
    }

    if (days.slice(35).every((day) => !day.inMonth && day.events.length === 0)) {
      return days.slice(0, 35);
    }
    return days;
  }, [eventsByDate, month, todayDate, year]);

  const listDays = useMemo(() => {
    const dates = [...eventsByDate.keys()].sort();
    return dates.map((date) => ({
      date,
      ...formatListDate(date),
      events: eventsByDate.get(date) ?? [],
    }));
  }, [eventsByDate]);


  const weekHoursTotal = useMemo(() => {
    const set = new Set(weekInfo.dates);
    return Math.round(
      events
        .filter((e) => set.has(e.workDate) && e.kind === "work" && e.status !== "callout")
        .reduce((acc, e) => acc + shiftPaidHours(e), 0) * 100
    ) / 100;
  }, [events, weekInfo.dates]);

  function handleExport() {
    const rows = [
      ["Date", "Start", "End", "Title", "Label", "Facility", "Kind"].join(","),
      ...events.map((event) =>
        [
          event.workDate,
          event.startTime,
          event.endTime,
          csvEscape(event.title),
          csvEscape(event.label),
          csvEscape(event.facility ?? ""),
          event.kind,
        ].join(",")
      ),
    ];
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = layout === "week" ? "schedule-" + bounds.start + ".csv" : `schedule-${monthKey}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const monthLabel =
    monthOptions.find((option) => option.value === monthKey)?.label ??
    new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(Date.UTC(year, month - 1, 1, 12))
    );

  const activeSelected = selectedDate ?? todayDate;
  const selectedEvents = eventsByDate.get(activeSelected) ?? [];

  const confirmShift = async (shiftId: string) => {
    setConfirmingId(shiftId);
    setError(null);
    try {
      const headers = await authHeaders();
      if (!headers) throw new Error("You need to sign in again.");
      const response = await fetch(`/api/applicant-portal/schedule/shifts/${encodeURIComponent(shiftId)}/confirm`, {
        method: "POST",
        headers,
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(payload.error || "Could not confirm this shift.");
      showToast("Shift confirmed.");
      refreshCalendar();
    } catch (err) {
      setError({ tab: "shifts", message: err instanceof Error ? err.message : "Could not confirm this shift." });
    } finally {
      setConfirmingId(null);
    }
  };

  async function handleAcceptOffer(offerId: string) {
    setOpenBusyId(offerId);
    setError(null);
    try {
      const headers = await authHeaders();
      if (!headers) throw new Error("You need to sign in again.");
      const res = await fetch("/api/applicant-portal/schedule/open-shifts", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "accept_offer", offerId }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        clientApprovalStatus?: string | null;
      };
      if (!res.ok) throw new Error(json.error || "Could not accept shift offer.");
      showToast(
        json.clientApprovalStatus === "pending"
          ? "Shift accepted · awaiting client approval."
          : "Shift accepted and added to your schedule.",
      );
      refreshCalendar();
      await loadOpenShifts();
    } catch (err) {
      setError({ tab: "open", message: err instanceof Error ? err.message : "Could not accept shift offer." });
    } finally {
      setOpenBusyId(null);
    }
  }

  async function handleDeclineOffer(offerId: string) {
    setOpenBusyId(offerId);
    setError(null);
    try {
      const headers = await authHeaders();
      if (!headers) throw new Error("You need to sign in again.");
      const res = await fetch("/api/applicant-portal/schedule/open-shifts", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "decline_offer", offerId }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not decline shift offer.");
      showToast("Shift offer declined.");
      await loadOpenShifts();
    } catch (err) {
      setError({ tab: "open", message: err instanceof Error ? err.message : "Could not decline shift offer." });
    } finally {
      setOpenBusyId(null);
    }
  }

  async function handleClaimOpenShift(shiftId: string) {
    setOpenBusyId(shiftId);
    setError(null);
    try {
      const headers = await authHeaders();
      if (!headers) throw new Error("You need to sign in again.");
      const res = await fetch("/api/applicant-portal/schedule/open-shifts", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "claim", shiftId }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        autoConfirmed?: boolean;
      };
      if (!res.ok) throw new Error(json.error || "Could not request shift.");
      showToast(
        json.autoConfirmed
          ? "Shift confirmed and added to your schedule."
          : "Request sent · waiting for coordinator approval.",
      );
      refreshCalendar();
      await loadOpenShifts();
    } catch (err) {
      setError({ tab: "open", message: err instanceof Error ? err.message : "Could not request shift." });
    } finally {
      setOpenBusyId(null);
    }
  }

  const failed = mainTab === "shifts" ? calendarFailed : mainTab === "open" ? openFailed : mainTab === "timeoff" && requestsFailed;
  const retry = mainTab === "open" ? loadOpenShifts : mainTab === "timeoff" ? loadRequests : refreshCalendar;
  const openBadgeCount =
    edition === "staffing"
      ? offers.length
      : openShifts.filter((s) => s.eligible && s.myClaimStatus !== "pending" && s.myClaimStatus !== "approved").length + offers.length;
  const pendingTimeOffCount = timeOffRequests.filter((r) => r.status === "pending").length;

  function renderShiftActionControls(event: WorkerScheduleEvent) {
    const isToday = event.workDate === todayDate;
    const isFutureOrToday = event.workDate >= todayDate;
    const canSwapOrDrop =
      isFutureOrToday &&
      event.kind === "work" &&
      event.status !== "callout" &&
      event.swapDropRequest?.status !== "pending";
    const canCallout = isFutureOrToday && event.kind === "work" && event.status !== "callout";

    return (
      <div className="flex flex-wrap items-center gap-2">
        {event.status === "unconfirmed" ? (
          <button
            type="button"
            disabled={confirmingId !== null}
            onClick={() => void confirmShift(event.id)}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[8px] bg-[color:var(--brand-button,var(--brand-primary))] px-3 text-xs font-semibold text-white disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
            {confirmingId === event.id ? "Confirming…" : "Confirm"}
          </button>
        ) : null}
        {isToday && event.kind === "work" && event.status !== "callout" ? (
          <Link
            href={withTenant("/application/applicant-dashboard/schedule", tenant)}
            className="inline-flex h-8 items-center gap-1 rounded-[8px] border border-[color:color-mix(in_srgb,var(--brand-primary)_30%,white)] bg-[color:color-mix(in_srgb,var(--brand-primary)_9%,white)] px-2.5 text-xs font-semibold text-[color:var(--brand-primary)] hover:bg-[color:color-mix(in_srgb,var(--brand-primary)_16%,white)]"
          >
            <Clock className="h-3.5 w-3.5" aria-hidden />
            Time clock →
          </Link>
        ) : null}
        {portalUi?.openRecruiterMessages ? (
          <button
            type="button"
            onClick={() => portalUi.openRecruiterMessages({shift:event.workDate,start:event.startTime.slice(0,5)})}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[8px] border border-[#E2E8F0] bg-white px-2.5 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden />
            Message scheduler
          </button>
        ) : null}
        {canSwapOrDrop ? (
          <button
            type="button"
            onClick={() => setSwapDropShift(event)}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[8px] border border-[#E2E8F0] bg-white px-2.5 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
          >
            <Repeat className="h-3.5 w-3.5" aria-hidden />
            Swap or drop
          </button>
        ) : null}
        {canCallout ? (
          <button
            type="button"
            onClick={() => setCalloutShift(event)}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[8px] border border-[#FECACA] bg-white px-2.5 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEF2F2]"
          >
            <PhoneOff className="h-3.5 w-3.5" aria-hidden />
            Call out
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className={`${WORKER_PORTAL_PAGE_PAD_CLASS} pb-8`}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <h1 className={WORKER_SCHEDULE_TITLE_CLASS} style={WORKER_SCHEDULE_TITLE_STYLE}>
            Hello {getFirstName(userName)}!
          </h1>
          <p className={WORKER_SCHEDULE_SUBTITLE_CLASS} style={WORKER_SCHEDULE_SUBTITLE_STYLE}>
            {mainTab === "avail" ? "Manage your weekly availability and one-off dates." :
              mainTab === "timeoff" ? "Request time off and track your requests." :
              mainTab === "open" ? "Review available shifts and offers." :
              layout === "week" ? "Here is your work schedule for this week." : "Here is your work schedule for this month."}
          </p>
        </div>
        <div className="inline-flex min-w-0 max-w-full flex-col gap-1 rounded-[12px] border border-[#E5E7EB] bg-white px-4 py-3 sm:flex-row sm:items-center sm:gap-3">
          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#94A3B8]">
            Next Shift
          </span>
          <span className="min-w-0 text-[14px] font-medium text-[#012352]" style={WORKER_SECTION_TITLE_STYLE}>
            {nextShift
              ? `${formatNextShiftDate(nextShift.workDate)} • ${nextShift.timeRange}`
              : loading ? "Loading?" : calendarFailed ? "Unavailable" : "No upcoming shifts"}
          </span>
        </div>
      </div>

      {/* Prototype Schedule Sub-tabs: My shifts | Open shifts / Shift offers | Availability | Time off */}
      <div
        role="tablist"
        aria-label="Schedule sections"
        className="worker-section-tabs mt-5 flex items-center gap-1 overflow-x-auto whitespace-nowrap border-b border-[#E5E7EB]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mainTab === "shifts"}
          onClick={() => setMainTab("shifts")}
          className={`inline-flex cursor-pointer items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
            mainTab === "shifts"
              ? "border-[color:var(--brand-primary)] text-[color:var(--brand-primary)]"
              : "border-transparent text-[#64748B] hover:text-[#334155]"
          }`}
        >
          My shifts
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mainTab === "open"}
          onClick={() => setMainTab("open")}
          className={`inline-flex cursor-pointer items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
            mainTab === "open"
              ? "border-[color:var(--brand-primary)] text-[color:var(--brand-primary)]"
              : "border-transparent text-[#64748B] hover:text-[#334155]"
          }`}
        >
          {edition === "staffing" ? "Shift offers" : "Open shifts"}
          {!openFailed && openBadgeCount > 0 ? (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[color:var(--brand-primary)] px-1.5 text-[11px] font-bold text-white">
              {openBadgeCount}
            </span>
          ) : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mainTab === "avail"}
          onClick={() => { setVisitedAvailability(true); setMainTab("avail"); }}
          className={`inline-flex cursor-pointer items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
            mainTab === "avail"
              ? "border-[color:var(--brand-primary)] text-[color:var(--brand-primary)]"
              : "border-transparent text-[#64748B] hover:text-[#334155]"
          }`}
        >
          Availability
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mainTab === "timeoff"}
          onClick={() => setMainTab("timeoff")}
          className={`inline-flex cursor-pointer items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
            mainTab === "timeoff"
              ? "border-[color:var(--brand-primary)] text-[color:var(--brand-primary)]"
              : "border-transparent text-[#64748B] hover:text-[#334155]"
          }`}
        >
          Time off
          {!requestsFailed && pendingTimeOffCount > 0 ? (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[color:color-mix(in_srgb,var(--brand-primary)_9%,white)] px-1.5 text-[11px] font-bold text-[color:var(--brand-primary)]">
              {pendingTimeOffCount}
            </span>
          ) : null}
        </button>
      </div>

      {toastMsg ? (
        <div
          role="status"
          className="mt-4 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-2.5 text-sm font-medium text-[#047857]"
        >
          {toastMsg}
        </div>
      ) : null}

      {error?.tab === mainTab ? (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {error.message}
        </div>
      ) : null}

      {failed && (
        <div role="alert" className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Could not load {mainTab === "shifts" ? "your schedule" : mainTab === "open" ? "available shifts" : "time off requests"}.
          <button type="button" className="font-semibold underline" onClick={() => void retry()}>Try again</button>
        </div>
      )}

      {mainTab === "open" && !openFailed ? (
        <WorkerOpenShiftsTab
          edition={edition}
          openShifts={openShifts}
          offers={offers}
          loading={openLoading}
          busyId={openBusyId}
          onAcceptOffer={handleAcceptOffer}
          onDeclineOffer={handleDeclineOffer}
          onClaimOpenShift={handleClaimOpenShift}
        />
      ) : null}

      {visitedAvailability && (
        <div hidden={mainTab !== "avail"}>
          <WorkerAvailabilityPanel onTimeOff={() => setMainTab("timeoff")} />
        </div>
      )}

      {mainTab === "timeoff" && !requestsFailed ? (
        <WorkerTimeOffTab
          requests={timeOffRequests}
          approvedTimeOff={approvedTimeOff}
          loading={timeOffLoading}
          onOpenRequestModal={() => setTimeOffModalOpen(true)}
        />
      ) : null}

      {mainTab === "shifts" && !calendarFailed ? (
        <div className={`${WORKER_SCHEDULE_CARD_CLASS} mt-5`}>
          <div className="worker-calendar-tools flex flex-col gap-3 border-b border-[#E5E7EB] px-4 py-3 xl:flex-row xl:flex-wrap xl:items-center xl:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-1">
                <button
                  type="button"
                  aria-label="Calendar view"
                  aria-pressed={layout === "month"}
                  onClick={() => setLayout("month")}
                  className={`inline-flex h-9 cursor-pointer items-center justify-center gap-1 rounded-md px-2 text-xs font-semibold transition ${
                    layout === "month"
                      ? "bg-[color:var(--brand-secondary)] text-white shadow-sm"
                      : "text-[#64748B] hover:text-[#334155]"
                  }`}
                >
                  <LayoutGrid className="h-4 w-4" /> Month
                </button>
                <button
                  type="button"
                  aria-label="Week view"
                  aria-pressed={layout === "week"}
                  onClick={() => {
                    const anchor = selectedDate ?? todayDate;
                    setWeekAnchorDate(anchor.startsWith(monthKey) ? anchor : monthKey + "-01");
                    setLayout("week");
                  }}
                  className={`inline-flex h-9 cursor-pointer items-center justify-center gap-1 rounded-md px-2 text-xs font-semibold transition ${
                    layout === "week"
                      ? "bg-[color:var(--brand-secondary)] text-white shadow-sm"
                      : "text-[#64748B] hover:text-[#334155]"
                  }`}
                >
                  <CalendarDays className="h-4 w-4" />
                  Week
                </button>
                <button
                  type="button"
                  aria-label="List view"
                  aria-pressed={layout === "list"}
                  onClick={() => setLayout("list")}
                  className={`inline-flex h-9 cursor-pointer items-center justify-center gap-1 rounded-md px-2 text-xs font-semibold transition ${
                    layout === "list"
                      ? "bg-[color:var(--brand-secondary)] text-white shadow-sm"
                      : "text-[#64748B] hover:text-[#334155]"
                  }`}
                >
                  <List className="h-4 w-4" /> List
                </button>
              </div>
              <button
                type="button"
                onClick={() => setMainTab("timeoff")}
                className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[color:var(--brand-secondary)] hover:underline"
              >
                <CalendarOff className="h-3.5 w-3.5" aria-hidden />
                Need time off?
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {layout === "week" ? (
                <div className="inline-flex max-w-full items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Previous week"
                    onClick={() => {
                      const [wy, wm, wd] = weekAnchorDate.split("-").map(Number);
                      const prev = easternDateString(addEasternDays(startOfEasternDay(new Date(Date.UTC(wy, wm - 1, wd, 12))), -7));
                      setWeekAnchorDate(prev);
                      changeMonth(prev.slice(0, 7));
                    }}
                    className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#374151] transition hover:bg-[#F8FAFC]"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="min-w-0 text-center text-xs font-semibold text-[#012352] sm:px-2 sm:text-sm">
                    {formatNextShiftDate(weekInfo.start)} – {formatNextShiftDate(weekInfo.end)} {!loading && " (" + weekHoursTotal + " h)"}
                  </span>
                  <button
                    type="button"
                    aria-label="Next week"
                    onClick={() => {
                      const [wy, wm, wd] = weekAnchorDate.split("-").map(Number);
                      const next = easternDateString(addEasternDays(startOfEasternDay(new Date(Date.UTC(wy, wm - 1, wd, 12))), 7));
                      setWeekAnchorDate(next);
                      changeMonth(next.slice(0, 7));
                    }}
                    className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#374151] transition hover:bg-[#F8FAFC]"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <>
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Previous month"
                      onClick={() => changeMonth(shiftMonthKey(monthKey, -1))}
                      className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#374151] transition hover:bg-[#F8FAFC]"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next month"
                      onClick={() => changeMonth(shiftMonthKey(monthKey, 1))}
                      className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#374151] transition hover:bg-[#F8FAFC]"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

                  <label className="relative inline-flex min-w-0 max-w-full items-center">
                    <span className="sr-only">Select month</span>
                    <select
                      aria-label="Select month"
                      value={monthKey}
                      onChange={(e) => changeMonth(e.target.value)}
                      className="h-10 min-w-0 max-w-full appearance-none rounded-lg border border-[#E5E7EB] bg-white pl-3 pr-9 text-[14px] font-medium text-[#374151] outline-none focus:border-[#94A3B8]"
                      style={WORKER_SECTION_TITLE_STYLE}
                    >
                      {!monthOptions.some(option => option.value === monthKey) && <option value={monthKey}>{monthLabel}</option>}
                      {monthOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-3 h-4 w-4 text-[#64748B]" />
                  </label>
                </>
              )}

              <button
                type="button"
                className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                onClick={() => {
                  setMonthKey(todayDate.slice(0, 7));
                  setWeekAnchorDate(todayDate);
                  setSelectedDate(todayDate);
                }}
              >
                Today
              </button>
              <button
                type="button"
                onClick={handleExport}
                disabled={loading || events.length === 0}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-4 text-[14px] font-semibold text-[#374151] transition hover:bg-[#F8FAFC] disabled:opacity-50"
                style={WORKER_SECTION_TITLE_STYLE}
              >
                <Download className="h-4 w-4" />
                Export
              </button>
            </div>
          </div>

          {loading ? (
            <div className="px-4 py-16 text-center text-[14px] text-[#64748B]">Loading schedule…</div>
          ) : layout === "month" ? (
            <MonthGrid
              days={calendarDays}
              monthLabel={monthLabel}
              selectedDate={activeSelected}
              onSelectDate={(date) => {
                setMonthKey(date.slice(0, 7));
                setSelectedDate(date);
              }}
              todayDate={todayDate}
              nowTime={nowTime}
            />
          ) : layout === "week" ? (
            <WeekGrid
              dates={weekInfo.dates}
              eventsByDate={eventsByDate}
              timeOff={monthTimeOff}
              selectedDate={activeSelected}
              onSelectDate={setSelectedDate}
              todayDate={todayDate}
              nowTime={nowTime}
            />
          ) : (
            <ListAgenda
              days={listDays}
              empty={!listDays.length}
              todayDate={todayDate}
              nowTime={nowTime}
              renderActions={renderShiftActionControls}
            />
          )}

          {!loading && layout==="month" && selectedEvents.some(event=>event.kind!=="work") && (
            <div className="space-y-1 px-4 pb-3">{selectedEvents.filter(event=>event.kind!=="work").map(event=><EventChip key={event.id} event={event} todayDate={todayDate} nowTime={nowTime}/>)}</div>
          )}
          {!loading && layout !== "list" && selectedEvents.some((event) => event.kind === "work") ? (
            <div className="space-y-2 border-t border-[#E5E7EB] px-4 py-3">
              <h2 className="text-sm font-semibold">{formatNextShiftDate(activeSelected)}</h2>
              {selectedEvents
                .filter((event) => event.kind === "work")
                .map((event) => {
                  const pill = statusPillForShift(event);
                  const path = [event.clientName, event.facility, event.department].filter(Boolean).join(" › ");
                  return (
                    <div
                      key={event.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#E5E7EB] px-3.5 py-2.5"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-semibold text-[#012352]">
                            {event.timeRange} · {event.title}
                          </span>
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${pill.className}`}>
                            {pill.label}
                          </span>
                        </div>
                        <div className="text-[12px] text-[#64748B]">
                          {path || "Scheduled location"}
                          {event.swapDropRequest?.targetWorkerName
                            ? ` · Swap with ${event.swapDropRequest.targetWorkerName}`
                            : ""}
                          {event.calloutReason ? ` · ${event.calloutReason}` : ""}
                        </div>
                        {event.notes ? <p className="text-[11px] text-[#475569]">{event.notes}</p> : null}
                        {event.tasks && event.tasks.length > 0 ? (
                          <p className="text-[11px] text-[#475569]">Tasks: {event.tasks.join(" · ")}</p>
                        ) : null}
                      </div>
                      {renderShiftActionControls(event)}
                    </div>
                  );
                })}
            </div>
          ) : null}

          {!loading && monthTimeOff.length > 0 ? (
            <div className="border-t border-[#E5E7EB] bg-[#F8FAFC] px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#475569]">
                <span className="font-semibold text-[#012352]">Time off this {layout === "week" ? "week" : "month"}:</span>
                {monthTimeOff.slice(0, 4).map((item) => (
                  <span
                    key={`${item.status}-${item.id}`}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      item.status === "approved"
                        ? "bg-[#ECFDF5] text-[#047857]"
                        : "bg-[#FEF3C7] text-[#92400E]"
                    }`}
                  >
                    {item.offType} · {item.startDate.slice(5)}
                    {item.endDate !== item.startDate ? `–${item.endDate.slice(5)}` : ""}
                    {item.allDay === false && item.startTime && item.endTime
                      ? ` (${item.startTime}–${item.endTime})`
                      : ""}
                    {item.status === "pending" ? " (pending)" : ""}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[#E5E7EB] px-4 py-3">
            <LegendDot color={WORKED_THEME.legend} label="Worked" />
            <LegendDot color={HOLIDAY_THEME.legend} label="Holiday" />
            <LegendDot color={ABSENCE_THEME.legend} label="PTO / Absent / Late" />
            <LegendDot color={UPCOMING_WORK_THEME.legend} label="Upcoming work" />
            <LegendDot color={CALLOUT_THEME.legend} label="Called out" />
          </div>
        </div>
      ) : null}

      {calloutShift ? (
        <WorkerCalloutModal
          shift={calloutShift}
          authHeaders={authHeaders}
          onClose={() => setCalloutShift(null)}
          onCompleted={(msg) => {
            setCalloutShift(null);
            showToast(msg);
            refreshCalendar();
          }}
        />
      ) : null}

      {swapDropShift ? (
        <WorkerSwapDropModal
          shift={swapDropShift}
          authHeaders={authHeaders}
          onClose={() => setSwapDropShift(null)}
          onCompleted={(msg) => {
            setSwapDropShift(null);
            showToast(msg);
            refreshCalendar();
            void loadRequests();
          }}
        />
      ) : null}

      {timeOffModalOpen ? (
        <WorkerTimeOffModal
          defaultDate={todayDate}
          authHeaders={authHeaders}
          onClose={() => setTimeOffModalOpen(false)}
          onCompleted={(msg) => {
            setTimeOffModalOpen(false);
            showToast(msg);
            refreshCalendar();
            void loadRequests();
          }}
        />
      ) : null}
    </div>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-[12px] text-[#64748B]">
      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} aria-hidden />
      {label}
    </span>
  );
}

function EventChip({
  event,
  todayDate,
  nowTime,
}: {
  event: WorkerScheduleEvent;
  todayDate: string;
  nowTime: string;
}) {
  const theme = themeForEvent(event, todayDate, nowTime);
  const isSpecial =
    event.kind === "travel" ||
    event.kind === "vacation" ||
    event.kind === "holiday" ||
    event.kind === "pto";

  return (
    <div
      title={`${event.timeRange} · ${event.label}`}
      className="flex min-w-0 items-start gap-1.5 rounded-lg border px-1.5 py-1.5"
      style={{
        backgroundColor: theme.bg,
        color: theme.text,
        borderColor: theme.border,
      }}
    >
      <span className="mt-0.5">
        <EventGlyph kind={event.kind} color={theme.dot} />
      </span>
      <span className="min-w-0 flex-1">
        {isSpecial ? (
          <span className="block truncate text-[10px] font-semibold leading-4">{event.label}</span>
        ) : (
          <>
            <span className="block truncate text-[10px] font-semibold leading-4">{event.timeRange}</span>
            <span className="block truncate text-[9px] font-medium leading-3 opacity-80">
              {event.status === "callout" ? "Called out" : event.label || "Working hours"}
            </span>
          </>
        )}
      </span>
    </div>
  );
}

function MonthGrid({
  days,
  monthLabel,
  selectedDate,
  onSelectDate,
  todayDate,
  nowTime,
}: {
  days: DayCell[];
  monthLabel: string;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  todayDate: string;
  nowTime: string;
}) {
  return (
    <div className="@container min-w-0 p-1.5 sm:p-4">
      <p className="sr-only">{monthLabel} calendar</p>
      <div className="min-w-0">
        <div className="grid grid-cols-7 gap-0.5 @min-[540px]:gap-2">
          {WEEKDAY_LABELS.map((label) => (
            <div
              key={label}
              className="py-2 text-center text-[10px] font-semibold uppercase text-slate-500 @min-[850px]:px-2 @min-[850px]:text-left"
            >
              {label}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-0.5 @min-[540px]:gap-2">
          {days.map((day) => {
            const selected = day.date === selectedDate;
            return (
              <button
                key={day.date}
                type="button"
                aria-pressed={selected}
                aria-current={day.isToday ? "date" : undefined}
                aria-label={[formatNextShiftDate(day.date),...day.events.map(event=>event.kind==="work"?event.timeRange+" "+event.title:event.label)].join(", ")}
                onClick={() => onSelectDate(day.date)}
                className={`flex min-h-[52px] min-w-0 flex-col items-center rounded-lg border bg-white py-1 text-left transition @min-[850px]:min-h-[118px] @min-[850px]:items-stretch @min-[850px]:rounded-xl @min-[850px]:p-2 ${
                  selected
                    ? "border-[color:var(--brand-secondary)] ring-1 ring-[color:var(--brand-secondary)]"
                    : "border-[#E5E7EB] hover:border-[#CBD5E1]"
                } ${day.inMonth ? "" : "bg-[#FCFCFD]"}`}
              >
                <div className="mb-1.5 flex items-center justify-between">
                  <span
                    className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[12px] font-semibold ${
                      day.isToday
                        ? "bg-[color:var(--brand-secondary)] text-white"
                        : day.inMonth
                          ? "text-[#111827]"
                          : "text-[#CBD5E1]"
                    }`}
                  >
                    {day.dayNumber}
                  </span>
                </div>
                <div className="flex gap-0.5 @min-[850px]:hidden" aria-hidden>
                  {day.events.slice(0,3).map(event => <span key={event.id} className="size-1.5 rounded-full" style={{backgroundColor:themeForEvent(event,todayDate,nowTime).dot}} />)}
                </div>
                <div className="hidden space-y-1 @min-[850px]:block">
                  {day.events.slice(0, 3).map((event) => (
                    <EventChip
                      key={event.id}
                      event={event}
                      todayDate={todayDate}
                      nowTime={nowTime}
                    />
                  ))}
                  {day.events.length > 3 ? (
                    <p className="px-1 text-[10px] font-medium text-[#64748B]">
                      +{day.events.length - 3} more
                    </p>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function WeekGrid({
  dates,
  eventsByDate,
  timeOff,
  selectedDate,
  onSelectDate,
  todayDate,
  nowTime,
}: {
  dates: string[];
  eventsByDate: Map<string, WorkerScheduleEvent[]>;
  timeOff: WorkerScheduleTimeOffItem[];
  selectedDate: string;
  onSelectDate: (date: string) => void;
  todayDate: string;
  nowTime: string;
}) {
  return (
    <div className="grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 sm:p-4">
      {dates.map((dateKey, idx) => {
        const dayEvents = eventsByDate.get(dateKey) ?? [];
        const dayOff = timeOff.find(
          (t) => t.status === "approved" && t.startDate <= dateKey && t.endDate >= dateKey,
        );
        const dayNum = Number(dateKey.slice(8, 10));
        const isToday = dateKey === todayDate;
        const selected = dateKey === selectedDate;
        return (
          <button
            key={dateKey}
            type="button"
            aria-pressed={selected}
            aria-current={isToday ? "date" : undefined}
            onClick={() => onSelectDate(dateKey)}
            className={`min-h-[140px] cursor-pointer rounded-xl border bg-white p-2.5 text-left transition ${
              selected
                ? "border-[color:var(--brand-secondary)] ring-1 ring-[color:var(--brand-secondary)]"
                : isToday
                  ? "border-[color:var(--brand-secondary)] bg-[color:color-mix(in_srgb,var(--brand-secondary)_5%,white)]"
                  : "border-[#E5E7EB] hover:border-[#CBD5E1]"
            }`}
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase text-[#64748B]">
                {WEEKDAY_LABELS[idx]}
              </span>
              <span
                className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-bold ${
                  isToday ? "bg-[color:var(--brand-secondary)] text-white" : "text-[#0F172A]"
                }`}
              >
                {dayNum}
              </span>
            </div>
            <div className="space-y-1.5">
              {dayEvents.map((ev) => {
                const pill = statusPillForShift(ev);
                return (
                  <div key={ev.id} className="space-y-0.5">
                    <EventChip event={ev} todayDate={todayDate} nowTime={nowTime} />
                    <span className={`inline-block rounded-full px-1.5 py-0.2 text-[9.5px] font-semibold ${pill.className}`}>
                      {pill.label}
                    </span>
                  </div>
                );
              })}
              {dayEvents.length === 0 && dayOff ? (
                <span className="inline-block rounded-md bg-[#ECFDF5] px-2 py-1 text-[11px] font-semibold text-[#047857]">
                  {dayOff.offType}
                </span>
              ) : dayEvents.length === 0 ? (
                <span className="block py-4 text-center text-xs text-[#CBD5E1]">–</span>
              ) : null}
            </div>
          </button>
        );
      })}
    </div>
  );
}

function ListAgenda({
  days,
  empty,
  todayDate,
  nowTime,
  renderActions,
}: {
  days: Array<{ date: string; primary: string; weekday: string; events: WorkerScheduleEvent[] }>;
  empty: boolean;
  todayDate: string;
  nowTime: string;
  renderActions: (event: WorkerScheduleEvent) => React.ReactNode;
}) {
  if (empty) {
    return (
      <div className="px-4 py-16 text-center text-[14px] text-[#64748B]">
        There is nothing scheduled this month.
      </div>
    );
  }

  return (
    <div className="divide-y divide-[#E5E7EB]">
      {days.map((day) => (
        <div
          key={day.date}
          className="grid gap-3 px-4 py-3 sm:grid-cols-[140px_minmax(0,1fr)] sm:items-start"
        >
          <div className="min-w-0">
            <p className="text-[14px] font-semibold text-[#111827]">{day.primary}</p>
            <p className="text-[12px] text-[#6B7280]">{day.weekday}</p>
          </div>
          <div className="space-y-2">
            {day.events.map((event) => {
              const theme = themeForEvent(event, todayDate, nowTime);
              const isSpecial =
                event.kind === "travel" ||
                event.kind === "vacation" ||
                event.kind === "holiday" ||
                event.kind === "pto";
              const pill = statusPillForShift(event);
              return (
                <div
                  key={event.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5"
                  style={{
                    backgroundColor: theme.bg,
                    borderColor: theme.border,
                    color: theme.text,
                  }}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex min-w-0 items-center gap-2 truncate text-[13px] font-semibold">
                        <EventGlyph kind={event.kind} color={theme.dot} />
                        <span className="truncate">
                          {isSpecial ? event.label : `${event.timeRange} · ${event.title}`}
                        </span>
                      </span>
                      {!isSpecial ? (
                        <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${pill.className}`}>
                          {pill.label}
                        </span>
                      ) : null}
                    </div>
                    <div className="text-[12px] opacity-85">
                      {[event.clientName, event.facility, event.department].filter(Boolean).join(" › ") ||
                        (event.kind === "work" ? event.label || "Working hours" : event.label)}
                    </div>
                  </div>
                  {!isSpecial ? renderActions(event) : null}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
