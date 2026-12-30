"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CalendarOff, Check, ChevronDown, Repeat, X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

function ModalSelect({
  children,
  className = "",
  ...props
}: ComponentProps<"select"> & { children: ReactNode }) {
  return (
    <div className="relative mt-1">
      <select
        {...props}
        className={`h-9 w-full appearance-none rounded-lg border border-[#CBD5E1] bg-white pl-3 pr-9 text-sm text-[#0F172A] outline-none focus:border-[color:var(--brand-primary)] ${className}`}
      >
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
        aria-hidden
      />
    </div>
  );
}
import type { WorkerScheduleEvent } from "@/lib/applicant-portal/load-worker-month-schedule";
import { OFF_TYPES } from "@/lib/scheduling/v1-contract";

type SwapOption = {
  shiftId: string;
  workerId: string;
  workerName: string;
  position: string;
  workDate: string;
  startTime: string;
  endTime: string;
  facilityName: string | null;
  sameRole: boolean;
};

function formatShortDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d, 12)));
}

function hoursUntilShift(shift: WorkerScheduleEvent): number {
  try {
    const startMs = Date.parse(`${shift.workDate}T${shift.startTime.slice(0, 5)}:00`);
    if (!Number.isFinite(startMs)) return 99;
    return (startMs - Date.now()) / 3_600_000;
  } catch {
    return 99;
  }
}

export function WorkerCalloutModal({
  shift,
  authHeaders,
  onClose,
  onCompleted,
}: {
  shift: WorkerScheduleEvent;
  authHeaders: () => Promise<Record<string, string> | null>;
  onClose: () => void;
  onCompleted: (message: string) => void;
}) {
  const [reason, setReason] = useState("Sick");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hrs = hoursUntilShift(shift);
  const isLate = hrs >= -1 && hrs < 2;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const headers = await authHeaders();
      if (!headers) throw new Error("You need to sign in again.");
      const res = await fetch(`/api/applicant-portal/schedule/shifts/${encodeURIComponent(shift.id)}/callout`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          reason,
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not submit call-out.");
      onCompleted("Call-out sent. Your coordinator is notified to find coverage.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit call-out.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Call out of shift"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 bg-[color:var(--brand-primary)] px-5 py-4 text-white">
          <div>
            <h2 className="text-base font-bold text-white" style={{ color: "#ffffff" }}>
              Call out sick
            </h2>
            <p className="mt-0.5 text-xs text-white/90" style={{ color: "rgba(255, 255, 255, 0.9)" }}>
              {formatShortDate(shift.workDate)} · {shift.timeRange} · {shift.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{ color: "#ffffff" }}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-white hover:bg-white/15"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {isLate ? (
            <div className="flex items-start gap-2 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] p-3 text-xs text-[#9A3412]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>
                This shift starts within 2 hours. Please also contact your coordinator directly after sending this call-out.
              </span>
            </div>
          ) : null}

          <label className="block text-xs font-semibold text-[#334155]">
            Reason
            <ModalSelect value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="Sick">Sick</option>
              <option value="Family emergency">Family emergency</option>
              <option value="Transportation">Transportation</option>
              <option value="Other">Other</option>
            </ModalSelect>
          </label>

          <label className="block text-xs font-semibold text-[#334155]">
            Note (optional)
            <textarea
              rows={2}
              maxLength={250}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Any details for your coordinator…"
              className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-2.5 py-2 text-sm text-[#0F172A]"
            />
          </label>

          <p className="text-xs text-[#64748B]">
            Your coordinator will see this shift as a call-out right away so coverage can be arranged.
          </p>

          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {error}
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-9 cursor-pointer rounded-lg border border-[#E2E8F0] px-3 text-xs font-semibold text-[#334155]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-9 cursor-pointer rounded-lg bg-[#B91C1C] px-4 text-xs font-semibold text-white hover:brightness-95 disabled:opacity-50"
            >
              {busy ? "Sending…" : "Send call-out"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function WorkerSwapDropModal({
  shift,
  authHeaders,
  onClose,
  onCompleted,
}: {
  shift: WorkerScheduleEvent;
  authHeaders: () => Promise<Record<string, string> | null>;
  onClose: () => void;
  onCompleted: (message: string) => void;
}) {
  const [kind, setKind] = useState<"swap" | "drop">("drop");
  const [swapOptions, setSwapOptions] = useState<SwapOption[]>([]);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [selectedTargetShiftId, setSelectedTargetShiftId] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoadingOptions(true);
      try {
        const headers = await authHeaders();
        if (!headers) return;
        const res = await fetch(
          `/api/applicant-portal/schedule/requests?swapOptionsForShiftId=${encodeURIComponent(shift.id)}`,
          { headers, cache: "no-store" },
        );
        const json = (await res.json().catch(() => ({}))) as { swapOptions?: SwapOption[] };
        if (cancelled) return;
        const list = json.swapOptions ?? [];
        setSwapOptions(list);
        if (list.length > 0) {
          setSelectedTargetShiftId(list[0].shiftId);
          setKind("swap");
        }
      } catch {
        // Keep drop option ready even if options lookup fails.
      } finally {
        if (!cancelled) setLoadingOptions(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authHeaders, shift.id]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanReason = reason.trim();
    if (cleanReason.length < 3) {
      setError("Add a short reason (at least 3 characters) so your coordinator understands.");
      return;
    }

    const selectedOption = swapOptions.find((o) => o.shiftId === selectedTargetShiftId) ?? null;
    if (kind === "swap" && !selectedOption) {
      setError("Select a coworker shift to swap with, or switch to Drop this shift.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const headers = await authHeaders();
      if (!headers) throw new Error("You need to sign in again.");
      const body =
        kind === "swap" && selectedOption
          ? {
              kind: "swap",
              shiftId: shift.id,
              targetWorkerId: selectedOption.workerId,
              targetShiftId: selectedOption.shiftId,
              reason: cleanReason,
            }
          : {
              kind: "drop",
              shiftId: shift.id,
              reason: cleanReason,
            };

      const res = await fetch("/api/applicant-portal/schedule/requests", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not submit request.");
      onCompleted(
        kind === "swap"
          ? "Swap request sent for coordinator approval."
          : "Drop request sent for coordinator approval.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit request.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Swap or drop this shift"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 bg-[color:var(--brand-primary)] px-5 py-4 text-white">
          <div>
            <h2
              className="flex items-center gap-1.5 text-base font-bold text-white"
              style={{ color: "#ffffff" }}
            >
              <Repeat className="h-4 w-4" style={{ color: "#ffffff" }} aria-hidden />
              Swap or drop this shift
            </h2>
            <p className="mt-0.5 text-xs text-white/90" style={{ color: "rgba(255, 255, 255, 0.9)" }}>
              {formatShortDate(shift.workDate)} · {shift.timeRange} · {shift.title}
              {shift.facility ? ` · ${shift.facility}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{ color: "#ffffff" }}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-white hover:bg-white/15"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="inline-flex w-full rounded-lg bg-[#F1F5F9] p-1">
            <button
              type="button"
              onClick={() => setKind("swap")}
              className={`flex-1 cursor-pointer rounded-md py-1.5 text-xs font-semibold transition ${
                kind === "swap" ? "bg-white text-[color:var(--brand-primary)] shadow-sm" : "text-[#64748B]"
              }`}
            >
              Swap with a coworker
            </button>
            <button
              type="button"
              onClick={() => setKind("drop")}
              className={`flex-1 cursor-pointer rounded-md py-1.5 text-xs font-semibold transition ${
                kind === "drop" ? "bg-white text-[color:var(--brand-primary)] shadow-sm" : "text-[#64748B]"
              }`}
            >
              Drop this shift
            </button>
          </div>

          {kind === "swap" ? (
            loadingOptions ? (
              <p className="text-xs text-[#64748B]">Loading coworker shifts…</p>
            ) : swapOptions.length === 0 ? (
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs text-[#64748B]">
                No upcoming coworker shifts are currently available to trade. You can switch to{" "}
                <button
                  type="button"
                  onClick={() => setKind("drop")}
                  className="cursor-pointer font-semibold text-[color:var(--brand-primary)] underline"
                >
                  Drop this shift
                </button>{" "}
                instead.
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-[#334155]">
                  Swap with coworker shift
                  <ModalSelect
                    value={selectedTargetShiftId}
                    onChange={(e) => setSelectedTargetShiftId(e.target.value)}
                  >
                    {swapOptions.map((opt) => (
                      <option key={opt.shiftId} value={opt.shiftId}>
                        {opt.workerName} · {formatShortDate(opt.workDate)} {opt.startTime}–{opt.endTime} ({opt.position}
                        {opt.facilityName ? ` · ${opt.facilityName}` : ""})
                      </option>
                    ))}
                  </ModalSelect>
                </label>
                <p className="mt-1 text-[11px] text-[#64748B]">
                  Your coordinator reviews and approves the swap before schedules change.
                </p>
              </div>
            )
          ) : (
            <p className="text-xs text-[#64748B]">
              You stay scheduled on this shift until your coordinator approves the drop and finds coverage.
            </p>
          )}

          <label className="block text-xs font-semibold text-[#334155]">
            Reason (required)
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="What’s going on?"
              className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-2.5 py-2 text-sm text-[#0F172A]"
            />
          </label>

          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {error}
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-9 cursor-pointer rounded-lg border border-[#E2E8F0] px-3 text-xs font-semibold text-[#334155]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || (kind === "swap" && swapOptions.length === 0)}
              className="h-9 cursor-pointer rounded-lg bg-[color:var(--brand-button,var(--brand-primary))] px-4 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
            >
              {busy ? "Sending…" : "Send request"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function WorkerTimeOffModal({
  defaultDate,
  authHeaders,
  onClose,
  onCompleted,
}: {
  defaultDate: string;
  authHeaders: () => Promise<Record<string, string> | null>;
  onClose: () => void;
  onCompleted: (message: string) => void;
}) {
  const [offType, setOffType] = useState<(typeof OFF_TYPES)[number]>("Vacation");
  const [startDate, setStartDate] = useState(defaultDate);
  const [endDate, setEndDate] = useState(defaultDate);
  const [allDay, setAllDay] = useState(true);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("13:00");
  const [note, setNote] = useState("");
  const [conflictCount, setConflictCount] = useState<number | "checking" | "failed">(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!startDate || (allDay ? !endDate || endDate < startDate : !startTime || endTime <= startTime)) {
      setConflictCount(0);
      return;
    }
    setConflictCount("checking");
    let cancelled = false;
    void (async () => {
      try {
        const headers = await authHeaders();
        if (!headers) throw new Error("Sign in required");
        const res = await fetch("/api/applicant-portal/schedule/requests", {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "time_off",
            offType,
            startDate,
            endDate: allDay ? endDate : startDate,
            allDay,
            startTime: allDay ? null : startTime,
            endTime: allDay ? null : endTime,
            previewOnly: true,
          }),
        });
        const json = (await res.json().catch(() => ({}))) as { conflictCount?: number };
        if (!cancelled) {
          setConflictCount(res.ok && typeof json.conflictCount === "number" ? json.conflictCount : "failed");
        }
      } catch {
        if (!cancelled) setConflictCount("failed");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [allDay, authHeaders, endDate, endTime, offType, startDate, startTime]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const effectiveEnd = allDay ? endDate : startDate;
    if (effectiveEnd < startDate) {
      setError("End date must be on or after start date.");
      return;
    }
    if (!allDay && endTime <= startTime) {
      setError("End time must be after start time.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const headers = await authHeaders();
      if (!headers) throw new Error("You need to sign in again.");
      const res = await fetch("/api/applicant-portal/schedule/requests", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "time_off",
          offType,
          startDate,
          endDate: effectiveEnd,
          allDay,
          startTime: allDay ? null : startTime,
          endTime: allDay ? null : endTime,
          note: note.trim() || null,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not send time-off request.");
      onCompleted("Time-off request sent to your coordinator for approval.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send time-off request.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Request time off"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 bg-[color:var(--brand-secondary)] px-5 py-4 text-white">
          <div>
            <h2
              className="flex items-center gap-1.5 text-base font-bold text-white"
              style={{ color: "#ffffff" }}
            >
              <CalendarOff className="h-4 w-4" style={{ color: "#ffffff" }} aria-hidden />
              Request time off
            </h2>
            <p className="mt-0.5 text-xs text-white/90" style={{ color: "rgba(255, 255, 255, 0.9)" }}>
              Your coordinator reviews and approves before shifts are released.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{ color: "#ffffff" }}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-white hover:bg-white/15"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <label className="block text-xs font-semibold text-[#334155]">
            Type
            <ModalSelect
              value={offType}
              onChange={(e) => setOffType(e.target.value as (typeof OFF_TYPES)[number])}
            >
              {OFF_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </ModalSelect>
          </label>

          <div className="grid grid-cols-1 min-[440px]:grid-cols-2 gap-3">
            <label className="block text-xs font-semibold text-[#334155]">
              {allDay ? "From" : "Date"}
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  if (endDate < e.target.value) setEndDate(e.target.value);
                }}
                className="mt-1 h-9 w-full rounded-lg border border-[#CBD5E1] px-2.5 text-sm text-[#0F172A]"
              />
            </label>
            {allDay ? (
              <label className="block text-xs font-semibold text-[#334155]">
                To
                <input
                  type="date"
                  required
                  min={startDate}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-[#CBD5E1] px-2.5 text-sm text-[#0F172A]"
                />
              </label>
            ) : (
              <div className="grid grid-cols-1 min-[440px]:grid-cols-2 gap-2">
                <label className="block text-xs font-semibold text-[#334155]">
                  Start
                  <input
                    type="time"
                    required
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-[#CBD5E1] px-2 text-xs text-[#0F172A]"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#334155]">
                  End
                  <input
                    type="time"
                    required
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-[#CBD5E1] px-2 text-xs text-[#0F172A]"
                  />
                </label>
              </div>
            )}
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2.5 text-xs font-medium text-[#334155]">
            <input
              type="checkbox"
              checked={!allDay}
              onChange={(e) => setAllDay(!e.target.checked)}
              className="peer sr-only"
            />
            <span
              aria-hidden
              style={{
                backgroundColor: !allDay ? "var(--brand-checkbox, var(--brand-primary))" : "#ffffff",
                borderColor: !allDay ? "var(--brand-checkbox, var(--brand-primary))" : "#CBD5E1",
              }}
              className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[6px] border transition peer-focus-visible:ring-2 peer-focus-visible:ring-[color:var(--brand-checkbox,var(--brand-primary))]/30"
            >
              {!allDay ? <Check className="h-3 w-3 text-white" style={{ color: "#ffffff" }} strokeWidth={3} /> : null}
            </span>
            Partial day (specific hours)
          </label>

          {conflictCount === "checking" ? (
            <p role="status" className="text-xs text-slate-500">Checking scheduled shifts…</p>
          ) : conflictCount === "failed" ? (
            <p role="status" className="text-xs text-amber-800">Could not check for overlapping shifts. Review your schedule before submitting.</p>
          ) : conflictCount > 0 ? (
            <div className="flex items-start gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>
                Overlaps {conflictCount} scheduled shift{conflictCount === 1 ? "" : "s"}. If approved,{" "}
                {conflictCount === 1 ? "that shift" : "those shifts"} will be opened for replacement.
              </span>
            </div>
          ) : null}

          <label className="block text-xs font-semibold text-[#334155]">
            Note (optional)
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note for your coordinator…"
              className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-2.5 py-2 text-sm text-[#0F172A]"
            />
          </label>

          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {error}
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-9 cursor-pointer rounded-lg border border-[#E2E8F0] px-3 text-xs font-semibold text-[#334155]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-9 cursor-pointer rounded-lg bg-[color:var(--brand-button,var(--brand-primary))] px-4 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
            >
              {busy ? "Sending…" : "Send request"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
