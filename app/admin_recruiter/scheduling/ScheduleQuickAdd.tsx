"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Bell, ChevronDown, User, X } from "lucide-react";
import { createPortal } from "react-dom";
import {
  addEasternDays,
  easternDateString,
  easternWallClockToDate,
  easternWeekdayIndex,
  formatEastern,
} from "@/lib/datetime/eastern";
import type { OpenShiftPickupRule } from "@/lib/scheduling/employee-schedule";
import { quickAddDurationMinutes, QUICK_ADD_MAX_MINUTES, QUICK_ADD_MAX_SLOTS } from "@/lib/scheduling/quick-add";
import type { CoverageGroup } from "@/lib/scheduling/schedule-coverage";

export type QuickAddDraft = {
  date: string;
  dates: string[];
  facilityId: string;
  departmentId: string;
  title: string;
};

export type QuickAddSubmit = {
  dates: string[];
  slots: number;
  facilityId: string;
  departmentId: string | null;
  title: string;
  startTime: string;
  endTime: string;
  pickupRule?: OpenShiftPickupRule;
  incentiveLabel?: string | null;
};

const PRESETS = [
  { id: "7-15", label: "7a–3p", start: "07:00", end: "15:00" },
  { id: "15-23", label: "3p–11p", start: "15:00", end: "23:00" },
  { id: "23-7", label: "11p–7a", start: "23:00", end: "07:00" },
  { id: "custom", label: "Custom…", start: "", end: "" },
] as const;

const CHIP_DAYS = [
  { offset: 0, label: "M", name: "Monday" },
  { offset: 1, label: "Tu", name: "Tuesday" },
  { offset: 2, label: "W", name: "Wednesday" },
  { offset: 3, label: "Th", name: "Thursday" },
  { offset: 4, label: "F", name: "Friday" },
  { offset: 5, label: "Sa", name: "Saturday" },
  { offset: 6, label: "Su", name: "Sunday" },
] as const;

function dateFromKey(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return easternWallClockToDate(year, month, day);
}

function mondayKey(dateKey: string) {
  const date = dateFromKey(dateKey);
  const weekday = easternWeekdayIndex(date);
  const offset = weekday === 0 ? -6 : 1 - weekday;
  return easternDateString(addEasternDays(date, offset));
}

function weekKeys(dateKey: string) {
  const monday = dateFromKey(mondayKey(dateKey));
  return CHIP_DAYS.map((day) => easternDateString(addEasternDays(monday, day.offset)));
}

function clockLabel(value: string) {
  const [hourText, minute] = value.slice(0, 5).split(":");
  const hour = Number(hourText);
  const suffix = hour >= 12 ? "p" : "a";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return minute === "00" ? `${hour12}${suffix}` : `${hour12}:${minute}${suffix}`;
}

const CLOCK_OPTIONS = Array.from({ length: 48 }, (_, index) => {
  const minutes = index * 30;
  const hour = String(Math.floor(minutes / 60)).padStart(2, "0");
  const minute = String(minutes % 60).padStart(2, "0");
  const value = `${hour}:${minute}`;
  return { value, label: clockLabel(value) };
});

function positionsAtLocation(groups: CoverageGroup[], facilityId: string, fallback: string) {
  const positions = new Set<string>();
  for (const group of groups) {
    for (const location of group.locations) {
      if (location.facilityId !== facilityId) continue;
      for (const department of location.departments) {
        for (const row of department.rows) {
          if (row.position.trim()) positions.add(row.position.trim());
        }
      }
    }
  }
  if (fallback.trim()) positions.add(fallback.trim());
  return Array.from(positions).sort((a, b) => a.localeCompare(b));
}

function departmentForPosition(
  groups: CoverageGroup[],
  facilityId: string,
  title: string,
  preferred: string
) {
  if (preferred) return preferred;
  for (const group of groups) {
    for (const location of group.locations) {
      if (location.facilityId !== facilityId) continue;
      for (const department of location.departments) {
        if (department.rows.some((row) => row.position === title)) return department.id ?? "";
      }
    }
  }
  return "";
}

const QUICK_ADD_WIDTH = 380;

function QuickAddSelect({
  label,
  value,
  disabled,
  onChange,
  children,
}: {
  label: string;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  const selected = Boolean(value);
  return (
    <span className="relative mt-1.5 block">
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className={`h-9 w-full appearance-none rounded-[8px] border bg-white py-0 pl-3 pr-10 text-xs outline-none transition ${
          disabled
            ? "cursor-not-allowed border-[#E2E8F0] bg-[#F8FAFC] text-[#94A3B8]"
            : selected
              ? "cursor-pointer border-[#CBD5E1] font-medium text-[#0F172A] hover:border-[#94A3B8] focus:border-[color:var(--brand-secondary,#012352)] focus:ring-2 focus:ring-[color:color-mix(in_srgb,var(--brand-secondary,#012352)_14%,transparent)]"
              : "cursor-pointer border-[#CBD5E1] text-[#64748B] hover:border-[#94A3B8] focus:border-[color:var(--brand-secondary,#012352)] focus:ring-2 focus:ring-[color:color-mix(in_srgb,var(--brand-secondary,#012352)_14%,transparent)]"
        }`}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden
        className={`pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 ${disabled ? "text-[#CBD5E1]" : "text-[#64748B]"}`}
      />
    </span>
  );
}

function headerLabel(dates: string[]) {
  const sorted = dates.slice().sort();
  if (sorted.length <= 1) {
    const only = sorted[0];
    return only ? formatEastern(only, { weekday: "short", month: "short", day: "numeric" }) : "";
  }
  const first = formatEastern(sorted[0], { weekday: "short", month: "short", day: "numeric" });
  const last = formatEastern(sorted[sorted.length - 1], { month: "short", day: "numeric" });
  return `${sorted.length} days · ${first} – ${last}`;
}

export default function ScheduleQuickAdd({
  draft,
  todayKey,
  siteLabel,
  workerLabel,
  isSmb,
  facilities,
  clients,
  coverageGroups,
  busy,
  error,
  onClose,
  onPost,
  onAssign,
  onMore,
}: {
  draft: QuickAddDraft;
  todayKey: string;
  siteLabel: string;
  workerLabel: string;
  isSmb: boolean;
  facilities: Array<{ id: string; name: string; clientId: string | null }>;
  clients: Array<{ id: string; name: string }>;
  coverageGroups: CoverageGroup[];
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onPost: (value: QuickAddSubmit) => void;
  onAssign: (value: QuickAddSubmit) => void;
  onMore: (value: QuickAddSubmit) => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const initialDays = (draft.dates.length > 0 ? draft.dates : [draft.date]).filter((date) => date >= todayKey);
  const [facilityId, setFacilityId] = useState(draft.facilityId);
  const [title, setTitle] = useState(draft.title);
  const [preset, setPreset] = useState<(typeof PRESETS)[number]["id"]>("7-15");
  const [startTime, setStartTime] = useState("07:00");
  const [endTime, setEndTime] = useState("15:00");
  const [slots, setSlots] = useState(1);
  const [days, setDays] = useState<string[]>(initialDays.length > 0 ? initialDays : []);
  const [pickupRule, setPickupRule] = useState<OpenShiftPickupRule>("approval");
  const [incentiveLabel, setIncentiveLabel] = useState("");
  const [rulesOpen, setRulesOpen] = useState(false);

  const chipDates = useMemo(() => weekKeys(draft.date), [draft.date]);
  const positions = useMemo(
    () => (facilityId ? positionsAtLocation(coverageGroups, facilityId, title) : []),
    [coverageGroups, facilityId, title]
  );
  const duration = quickAddDurationMinutes(startTime, endTime);
  const timeValid = duration !== null && duration <= QUICK_ADD_MAX_MINUTES;
  const ready = Boolean(facilityId && title && timeValid && days.length > 0 && !busy);
  const postCount = days.length * slots;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const onPointerDown = (event: MouseEvent) => {
      const panel = panelRef.current;
      if (!panel) return;
      if (panel.contains(event.target as Node)) return;
      if (panel.contains(document.activeElement)) return;
      onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [onClose]);

  const submitValue = (): QuickAddSubmit => ({
    dates: days.slice().sort(),
    slots,
    facilityId,
    departmentId: departmentForPosition(coverageGroups, facilityId, title, draft.departmentId) || null,
    title,
    startTime,
    endTime,
    pickupRule,
    incentiveLabel: incentiveLabel.trim() || null,
  });

  const toggleDay = (dateKey: string) => {
    if (dateKey < todayKey) return;
    setDays((current) => {
      if (current.includes(dateKey)) {
        return current.length === 1 ? current : current.filter((item) => item !== dateKey);
      }
      return [...current, dateKey];
    });
  };

  const toggleWeekdays = () => {
    const weekdays = chipDates.slice(0, 5).filter((date) => date >= todayKey);
    if (days.length >= 5 && weekdays.length > 0) {
      const anchor = draft.date >= todayKey ? draft.date : weekdays[0];
      setDays(anchor ? [anchor] : []);
      return;
    }
    setDays(weekdays);
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Quick add"
      className="fixed z-[60] w-[min(380px,calc(100vw-16px))] rounded-[12px] border border-[#E2E8F0] bg-white shadow-[0_16px_40px_rgba(15,23,42,0.18)]"
      style={{ left: `max(8px, calc(50% - ${QUICK_ADD_WIDTH / 2}px))`, top: 120 }}
    >
      <div className="flex items-start justify-between gap-3 border-b border-[#F1F5F9] px-4 py-3">
        <div className="min-w-0">
          <div className="text-sm font-bold text-[#0F172A]">Quick add</div>
          <div className="truncate text-[11px] font-medium text-[#64748B]">{headerLabel(days.length ? days : [draft.date])}</div>
        </div>
        <button
          type="button"
          aria-label="Close quick add"
          onClick={onClose}
          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[8px] text-[#64748B] hover:bg-[#F8FAFC]"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>

      <div className="space-y-3 px-4 py-3.5">
        <label className="block text-[11px] font-semibold text-[#475569]">
          {siteLabel}
          <QuickAddSelect
            label={siteLabel}
            value={facilityId}
            onChange={(next) => {
              setFacilityId(next);
              const nextPositions = positionsAtLocation(coverageGroups, next, "");
              setTitle((current) => (nextPositions.includes(current) ? current : ""));
            }}
          >
            <option value="">Choose {siteLabel.toLowerCase()}…</option>
            {facilities.map((facility) => {
              const clientName = !isSmb && facility.clientId ? clients.find((client) => client.id === facility.clientId)?.name : null;
              return (
                <option key={facility.id} value={facility.id}>
                  {clientName ? `${facility.name} · ${clientName}` : facility.name}
                </option>
              );
            })}
          </QuickAddSelect>
        </label>

        <label className="block text-[11px] font-semibold text-[#475569]">
          Position
          <QuickAddSelect
            label="Position"
            value={title}
            disabled={!facilityId}
            onChange={setTitle}
          >
            <option value="">Choose position…</option>
            {positions.map((position) => (
              <option key={position} value={position}>
                {position}
              </option>
            ))}
          </QuickAddSelect>
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block min-w-0 text-[11px] font-semibold text-[#475569]">
            Time
            <QuickAddSelect
              label="Time"
              value={preset}
              onChange={(value) => {
                const next = PRESETS.find((item) => item.id === value) ?? PRESETS[0];
                setPreset(next.id);
                if (next.id !== "custom") {
                  setStartTime(next.start);
                  setEndTime(next.end);
                }
              }}
            >
              {PRESETS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </QuickAddSelect>
          </label>
          <div className="min-w-0 text-[11px] font-semibold text-[#475569]">
            Slots
            <div className="mt-1.5 flex h-9 w-full items-center justify-between rounded-[8px] border border-[#CBD5E1] px-1">
              <button
                type="button"
                aria-label="Decrease slots"
                onClick={() => setSlots((value) => Math.max(1, value - 1))}
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center text-sm font-bold text-[#334155]"
              >
                −
              </button>
              <span className="min-w-6 text-center text-xs font-bold text-[#0F172A]">{slots}</span>
              <button
                type="button"
                aria-label="Increase slots"
                onClick={() => setSlots((value) => Math.min(QUICK_ADD_MAX_SLOTS, value + 1))}
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center text-sm font-bold text-[#334155]"
              >
                +
              </button>
            </div>
          </div>
        </div>

        {preset === "custom" ? (
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-[11px] font-semibold text-[#475569]">
              Start
              <QuickAddSelect label="Start" value={startTime} onChange={setStartTime}>
                {CLOCK_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </QuickAddSelect>
            </label>
            <label className="block text-[11px] font-semibold text-[#475569]">
              End
              <QuickAddSelect label="End" value={endTime} onChange={setEndTime}>
                {CLOCK_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.value <= startTime ? `${option.label} (+1)` : option.label}
                  </option>
                ))}
              </QuickAddSelect>
            </label>
          </div>
        ) : null}

        <div className="flex items-center gap-1.5">
          <span className="mr-1 text-[11px] font-semibold text-[#475569]">Days</span>
          {chipDates.map((dateKey, index) => {
            const past = dateKey < todayKey;
            const on = days.includes(dateKey);
            return (
              <button
                key={dateKey}
                type="button"
                aria-label={CHIP_DAYS[index].name}
                aria-pressed={on}
                disabled={past}
                title={formatEastern(dateKey, { weekday: "long", month: "short", day: "numeric" })}
                onClick={() => toggleDay(dateKey)}
                className={`h-8 min-w-8 cursor-pointer rounded-full px-1.5 text-[11px] font-bold ${
                  past
                    ? "cursor-not-allowed bg-[#F1F5F9] text-[#CBD5E1]"
                    : on
                      ? "bg-[color:var(--brand-secondary,#012352)] text-white"
                      : "bg-[#F8FAFC] text-[#475569] hover:bg-[#E2E8F0]"
                }`}
              >
                {CHIP_DAYS[index].label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={toggleWeekdays}
            className="ml-auto cursor-pointer text-[11px] font-semibold text-[color:var(--brand-primary,#BC8B41)]"
          >
            {days.length >= 5 ? "One day" : "Mon–Fri"}
          </button>
        </div>

        {error ? (
          <p role="alert" className="text-[11px] font-medium text-[#B91C1C]">
            {error}
          </p>
        ) : null}

        <div>
          <button
            type="button"
            onClick={() => setRulesOpen((open) => !open)}
            className="cursor-pointer text-[11px] font-semibold text-[#64748B] hover:text-[#0F172A]"
          >
            {rulesOpen ? "− Hide open-shift pickup rules" : "+ Pickup rule & incentive"}
          </button>
          {rulesOpen ? (
            <div className="mt-2 grid grid-cols-2 gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
              <label className="block text-[10.5px] font-semibold text-[#475569]">
                Pickup rule
                <select
                  aria-label="Open shift pickup rule"
                  value={pickupRule}
                  onChange={(e) => setPickupRule(e.target.value as OpenShiftPickupRule)}
                  className="mt-1 h-8 w-full rounded border border-[#CBD5E1] bg-white px-2 text-xs"
                >
                  <option value="approval">Approval required</option>
                  <option value="auto_confirm">Auto-confirm</option>
                </select>
              </label>
              <label className="block text-[10.5px] font-semibold text-[#475569]">
                Incentive tag
                <input
                  type="text"
                  maxLength={80}
                  value={incentiveLabel}
                  onChange={(e) => setIncentiveLabel(e.target.value)}
                  placeholder="+$5/hr"
                  className="mt-1 h-8 w-full rounded border border-[#CBD5E1] bg-white px-2 text-xs"
                />
              </label>
            </div>
          ) : null}
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            disabled={!ready}
            onClick={() => onPost(submitValue())}
            className="inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] bg-[color:var(--brand-primary,#BC8B41)] px-3 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Bell className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {postCount > 1 ? `Post ${postCount} open shifts` : "Post as open shift"}
          </button>
          <button
            type="button"
            disabled={!ready}
            onClick={() => onAssign(submitValue())}
            className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] border border-[#CBD5E1] px-3 text-xs font-semibold text-[#0F172A] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <User className="h-3.5 w-3.5" aria-hidden />
            Assign {workerLabel}…
          </button>
        </div>
        <button
          type="button"
          onClick={() => onMore(submitValue())}
          className="cursor-pointer text-[11px] font-semibold text-[color:var(--brand-secondary,#012352)]"
        >
          More options
        </button>
      </div>
    </div>,
    document.body
  );
}
