"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, X } from "lucide-react";
import { ListTableCheckbox } from "@/app/admin_recruiter/components/ListTableCheckbox";
import SettingsSelect from "@/app/admin_recruiter/settings/SettingsSelect";
import { easternDateString } from "@/lib/datetime/eastern";
import {
  timeOffOverlapsShift,
  type EmployeeScheduleEmployee,
  type EmployeeScheduleShift,
} from "@/lib/scheduling/employee-schedule";
import { OFF_TYPES } from "@/lib/scheduling/v1-contract";

const HALF_HOUR_OPTIONS = Array.from({ length: 48 }, (_, index) => {
  const totalMinutes = index * 30;
  const hour24 = Math.floor(totalMinutes / 60);
  const minute = totalMinutes % 60;
  const value = `${String(hour24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  const period = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const label = `${hour12}:${String(minute).padStart(2, "0")} ${period}`;
  return { value, label };
});

export type AddTimeOffSavedResult = {
  timeOff: {
    id: string;
    workerId: string;
    offType: string;
    startDate: string;
    endDate: string;
    allDay: boolean;
    startTime: string | null;
    endTime: string | null;
    notes: string | null;
  };
  workerName: string;
  releasedCount: number;
  releasedShiftIds: string[];
};

export function ScheduleAddTimeOffModal({
  employees,
  shifts = [],
  isSmb = false,
  initialWorkerId,
  initialDate,
  onClose,
  onSaved,
}: {
  employees: EmployeeScheduleEmployee[];
  shifts?: EmployeeScheduleShift[];
  isSmb?: boolean;
  initialWorkerId?: string;
  initialDate?: string;
  onClose: () => void;
  onSaved: (result: AddTimeOffSavedResult) => void;
}) {
  const todayStr = useMemo(() => easternDateString(new Date()), []);
  const defaultDate = initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate) ? initialDate : todayStr;
  const [workerId, setWorkerId] = useState(() => initialWorkerId || "");
  const [offType, setOffType] = useState<(typeof OFF_TYPES)[number]>("Vacation");
  const [startDate, setStartDate] = useState(defaultDate);
  const [endDate, setEndDate] = useState(defaultDate);
  const [allDay, setAllDay] = useState(true);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("13:00");
  const [notes, setNotes] = useState("");
  const [serverConflictCount, setServerConflictCount] = useState<number | null>(null);
  const [checkingConflicts, setCheckingConflicts] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose, submitting]);

  const selectedEmployee = useMemo(
    () => employees.find((item) => item.id === workerId || item.profileId === workerId) ?? null,
    [employees, workerId],
  );

  const localConflictCount = useMemo(() => {
    if (!workerId || !startDate || !endDate || endDate < startDate) return 0;
    if (!allDay && endTime <= startTime) return 0;
    const ids = new Set([workerId, selectedEmployee?.id, selectedEmployee?.profileId].filter(Boolean));
    return shifts.filter((shift) => {
      if (!shift.workerId || !ids.has(shift.workerId)) return false;
      const status = shift.status ?? "confirmed";
      if (status !== "confirmed" && status !== "unconfirmed") return false;
      return timeOffOverlapsShift(
        {
          startDate,
          endDate,
          allDay,
          startTime: allDay ? null : startTime,
          endTime: allDay ? null : endTime,
        },
        shift,
      );
    }).length;
  }, [allDay, endDate, endTime, selectedEmployee, shifts, startDate, startTime, workerId]);

  useEffect(() => {
    if (!workerId || !startDate || !endDate || endDate < startDate) {
      setServerConflictCount(null);
      return;
    }
    if (!allDay && endTime <= startTime) {
      setServerConflictCount(null);
      return;
    }

    let cancelled = false;
    setCheckingConflicts(true);
    const params = new URLSearchParams({
      workerId,
      startDate,
      endDate,
      allDay: String(allDay),
    });
    if (!allDay) {
      params.set("startTime", startTime);
      params.set("endTime", endTime);
    }

    void fetch(`/api/admin/scheduling/time-off?${params.toString()}`, { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as { conflictCount?: number };
        if (cancelled) return;
        if (response.ok && typeof data.conflictCount === "number") {
          setServerConflictCount(data.conflictCount);
        } else {
          setServerConflictCount(null);
        }
      })
      .catch(() => {
        if (!cancelled) setServerConflictCount(null);
      })
      .finally(() => {
        if (!cancelled) setCheckingConflicts(false);
      });

    return () => {
      cancelled = true;
    };
  }, [allDay, endDate, endTime, startDate, startTime, workerId]);

  const conflictCount = serverConflictCount ?? localConflictCount;
  const timeInvalid = !allDay && endTime <= startTime;
  const dateInvalid = !startDate || !endDate || endDate < startDate;
  const canSubmit = Boolean(workerId) && !dateInvalid && !timeInvalid && !submitting;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/scheduling/time-off", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workerId,
          offType,
          startDate,
          endDate,
          allDay,
          startTime: allDay ? null : startTime,
          endTime: allDay ? null : endTime,
          notes: notes.trim() || null,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as AddTimeOffSavedResult & { error?: string };
      if (!response.ok) {
        throw new Error(data.error || "Failed to save time off.");
      }
      onSaved(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save time off.");
    } finally {
      setSubmitting(false);
    }
  };

  const workerLabel = isSmb ? "Employee" : "Worker";
  const workerOptions = useMemo(
    () =>
      employees.map((employee) => ({
        value: employee.id,
        label: employee.name,
      })),
    [employees],
  );
  const typeOptions = useMemo(
    () => OFF_TYPES.map((type) => ({ value: type, label: type })),
    [],
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Add time off"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-[540px] overflow-hidden rounded-[14px] border border-[#E2E8F0] bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#F1F5F9] px-5 py-4">
          <div>
            <h2 className="text-[17px] font-bold text-[#0F172A]">Add time off</h2>
            <p className="mt-0.5 text-[12.5px] text-[#64748B]">
              Approved time off blocks scheduling and is excluded from suggestions and open-shift alerts.
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="space-y-3.5 px-5 py-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="min-w-0 sm:col-span-2">
                <span className="mb-1 block text-xs font-semibold text-[#334155]">{workerLabel}</span>
                <SettingsSelect
                  aria-label={workerLabel}
                  value={workerId}
                  options={workerOptions}
                  onChange={setWorkerId}
                  disabled={employees.length === 0}
                  searchable
                  searchPlaceholder={`Search ${workerLabel.toLowerCase()}s...`}
                  placeholder={
                    employees.length === 0
                      ? `No ${workerLabel.toLowerCase()}s available`
                      : `Select ${workerLabel.toLowerCase()}`
                  }
                />
              </div>

              <div className="min-w-0">
                <span className="mb-1 block text-xs font-semibold text-[#334155]">Type</span>
                <SettingsSelect
                  aria-label="Type"
                  value={offType}
                  options={typeOptions}
                  menuMinWidth={190}
                  onChange={(next) => setOffType(next as (typeof OFF_TYPES)[number])}
                />
              </div>
            </div>

            {selectedEmployee ? (
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#334155]">Job role</span>
                <input
                  type="text"
                  aria-label="Job role"
                  readOnly
                  value={selectedEmployee.jobRole?.trim() || "—"}
                  className="h-10 w-full cursor-default rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm text-[#475569] outline-none"
                />
              </label>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#334155]">From</span>
                <input
                  type="date"
                  aria-label="From"
                  value={startDate}
                  onChange={(event) => {
                    const nextStart = event.target.value;
                    setStartDate(nextStart);
                    if (nextStart && endDate && endDate < nextStart) {
                      setEndDate(nextStart);
                    }
                  }}
                  className="h-10 w-full cursor-pointer rounded-[8px] border border-[#CBD5E1] bg-white px-3 text-sm text-[#0F172A] outline-none focus:border-[color:var(--brand-secondary,#012352)]"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#334155]">To</span>
                <input
                  type="date"
                  aria-label="To"
                  value={endDate}
                  min={startDate || undefined}
                  onChange={(event) => setEndDate(event.target.value)}
                  className="h-10 w-full cursor-pointer rounded-[8px] border border-[#CBD5E1] bg-white px-3 text-sm text-[#0F172A] outline-none focus:border-[color:var(--brand-secondary,#012352)]"
                />
              </label>
            </div>

            <div className="space-y-2.5">
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[#0F172A]">
                <ListTableCheckbox
                  checked={allDay}
                  onChange={(event) => setAllDay(event.target.checked)}
                />
                <span>All day</span>
              </label>

              {!allDay ? (
                <div className="grid grid-cols-2 gap-3">
                  <div className="min-w-0">
                    <span className="mb-1 block text-xs font-semibold text-[#334155]">From time</span>
                    <SettingsSelect
                      aria-label="From time"
                      value={startTime}
                      options={HALF_HOUR_OPTIONS}
                      onChange={setStartTime}
                    />
                  </div>
                  <div className="min-w-0">
                    <span className="mb-1 block text-xs font-semibold text-[#334155]">To time</span>
                    <SettingsSelect
                      aria-label="To time"
                      value={endTime}
                      options={HALF_HOUR_OPTIONS}
                      onChange={setEndTime}
                    />
                  </div>
                </div>
              ) : null}
              {timeInvalid ? (
                <p className="text-xs font-medium text-[#B91C1C]">
                  End time must be after start time.
                </p>
              ) : null}
            </div>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-[#334155]">Note (optional)</span>
              <input
                type="text"
                aria-label="Note (optional)"
                value={notes}
                maxLength={500}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="e.g. Family trip"
                className="h-10 w-full rounded-[8px] border border-[#CBD5E1] bg-white px-3 text-sm text-[#0F172A] outline-none focus:border-[color:var(--brand-secondary,#012352)]"
              />
            </label>

            {conflictCount > 0 ? (
              <div
                role="status"
                className="flex items-start gap-2 rounded-[10px] border border-[#FED7AA] bg-[#FFF7ED] px-3 py-2.5 text-[12.5px] font-medium text-[#9A3412]"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#EA580C]" aria-hidden />
                <span>
                  {selectedEmployee?.name || `This ${workerLabel.toLowerCase()}`} has{" "}
                  <b>
                    {conflictCount} assigned shift{conflictCount === 1 ? "" : "s"}
                  </b>{" "}
                  in this period. They will be released as open shifts.
                </span>
              </div>
            ) : checkingConflicts ? (
              <p className="text-xs text-[#64748B]">Checking assigned shifts in this period…</p>
            ) : null}

            {error ? (
              <div role="alert" className="rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#B91C1C]">
                {error}
              </div>
            ) : null}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[#F1F5F9] px-5 py-3.5">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="h-9 cursor-pointer rounded-[8px] border border-[#CBD5E1] bg-white px-3.5 text-sm font-semibold text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] bg-[color:var(--brand-primary,#BC8B41)] px-3.5 text-sm font-semibold text-white shadow-xs transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Check className="h-4 w-4" aria-hidden />
              {submitting ? "Saving…" : "Add time off"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
