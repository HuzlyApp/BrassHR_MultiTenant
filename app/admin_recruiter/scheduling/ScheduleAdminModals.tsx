"use client";

import { useEffect, useMemo, useState } from "react";
import type {
  EmployeeScheduleEmployee,
  ScheduleAvailabilityDay,
  ScheduleWeeklyBudget,
  ScheduleWorkerAvailability,
} from "@/lib/scheduling/employee-schedule";
import { AVAILABILITY_BANDS, defaultAvailabilityDays } from "@/lib/scheduling/schedule-availability";
import { shortShiftRange } from "@/lib/scheduling/schedule-coverage";

export { SchedulePublishModal } from "@/app/admin_recruiter/scheduling/SchedulePublishModal";
export {
  ScheduleAddTimeOffModal,
  type AddTimeOffSavedResult,
} from "@/app/admin_recruiter/scheduling/ScheduleAddTimeOffModal";

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const BAND_LABELS: Record<(typeof AVAILABILITY_BANDS)[number], string> = {
  morning: "Morning 6a–12p",
  afternoon: "Afternoon 12p–6p",
  evening: "Evening 6p–12a",
  overnight: "Overnight 12a–6a",
};

type ApprovedTimeOff = {
  id: string;
  offType: string;
  startDate: string;
  endDate: string;
  allDay?: boolean;
  startTime?: string | null;
  endTime?: string | null;
};
type UnavailableDraft = { date: string; note: string };

export function ScheduleAvailabilityModal({
  employees,
  availability,
  onClose,
  onSaved,
  onAddTimeOff,
}: {
  employees: EmployeeScheduleEmployee[];
  availability: ScheduleWorkerAvailability[];
  onClose: () => void;
  onSaved: () => void;
  onAddTimeOff?: (workerId: string) => void;
}) {
  const [workerId, setWorkerId] = useState(employees[0]?.id ?? "");
  const current = availability.find((item) => item.workerId === workerId);
  const [maxHours, setMaxHours] = useState(current?.maxHoursPerWeek ?? 40);
  const [days, setDays] = useState<ScheduleAvailabilityDay[]>(current?.days ?? defaultAvailabilityDays());
  const [unavailable, setUnavailable] = useState<UnavailableDraft[]>([]);
  const [approvedTimeOff, setApprovedTimeOff] = useState<ApprovedTimeOff[]>([]);
  const [draftDate, setDraftDate] = useState("");
  const [draftNote, setDraftNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const persist = async (next: {
    days?: ScheduleAvailabilityDay[];
    maxHoursPerWeek?: number;
    unavailableDates?: UnavailableDraft[];
  }) => {
    if (!workerId) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/scheduling/availability", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workerId,
          maxHoursPerWeek: next.maxHoursPerWeek ?? maxHours,
          days: next.days ?? days,
          unavailableDates: next.unavailableDates ?? unavailable,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(data.error || "Save failed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!workerId) return;
    let cancelled = false;
    void fetch(`/api/admin/scheduling/availability?workerId=${encodeURIComponent(workerId)}`)
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as ScheduleWorkerAvailability & {
          approvedTimeOff?: ApprovedTimeOff[];
          error?: string;
        };
        if (!response.ok) throw new Error(data.error || "Could not load availability.");
        if (cancelled) return;
        setMaxHours(data.maxHoursPerWeek ?? 40);
        setDays(data.days?.length ? data.days : defaultAvailabilityDays());
        setUnavailable(
          (data.unavailableDateNotes ?? data.unavailableDates?.map((date) => ({ date, note: null })) ?? []).map((item) => ({
            date: item.date,
            note: item.note ?? "",
          })),
        );
        setApprovedTimeOff(data.approvedTimeOff ?? []);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const next = availability.find((item) => item.workerId === workerId);
        setMaxHours(next?.maxHoursPerWeek ?? employees.find((employee) => employee.id === workerId)?.maxHoursPerWeek ?? 40);
        setDays(next?.days ?? defaultAvailabilityDays());
        setUnavailable((next?.unavailableDates ?? []).map((date) => ({ date, note: "" })));
        setError(err instanceof Error ? err.message : "Could not load availability.");
      });
    return () => {
      cancelled = true;
    };
  }, [workerId, availability, employees]);

  const toggle = (weekday: number, band: (typeof AVAILABILITY_BANDS)[number]) => {
    setDays((currentDays) => {
      const next = currentDays.map((day) => (day.weekday === weekday ? { ...day, [band]: !day[band] } : day));
      void persist({ days: next });
      return next;
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Edit availability"
        onClick={(event) => event.stopPropagation()}
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[12px] bg-white p-5 shadow-2xl"
      >
        <h2 className="text-lg font-bold text-[#0F172A]">Edit availability</h2>
        <p className="mt-1 text-sm text-[#64748B]">Weekly availability by part of day. Days with nothing ticked are treated as unavailable.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-sm">
            <span className="mb-1 block text-[#64748B]">Worker</span>
            <select
              value={workerId}
              onChange={(event) => setWorkerId(event.target.value)}
              className="h-9 w-full rounded-[8px] border border-[#CBD5E1] px-2"
            >
              {employees.map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.name} · {employee.jobRole}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-[#64748B]">Max hours per week</span>
            <input
              type="number"
              min={8}
              max={60}
              value={maxHours}
              onChange={(event) => setMaxHours(Number(event.target.value))}
              onBlur={() => void persist({ maxHoursPerWeek: maxHours })}
              className="h-9 w-full rounded-[8px] border border-[#CBD5E1] px-2"
            />
          </label>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-center text-xs">
            <thead>
              <tr>
                <th className="px-1 py-1 text-left">Band</th>
                {WEEKDAY_LABELS.map((label) => (
                  <th key={label} className="px-1 py-1">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {AVAILABILITY_BANDS.map((band) => (
                <tr key={band}>
                  <td className="px-1 py-1 text-left">{BAND_LABELS[band]}</td>
                  {WEEKDAY_ORDER.map((weekday) => {
                    const day = days.find((item) => item.weekday === weekday) ?? { weekday, morning: true, afternoon: true, evening: true, overnight: true };
                    return (
                      <td key={`${band}-${weekday}`} className="px-1 py-1">
                        <button
                          type="button"
                          aria-pressed={day[band]}
                          onClick={() => toggle(weekday, band)}
                          className={`h-7 w-7 cursor-pointer rounded-[6px] border text-[10px] font-bold ${
                            day[band] ? "border-[#047857] bg-[#ECFDF5] text-[#047857]" : "border-[#E2E8F0] bg-white text-[#94A3B8]"
                          }`}
                        >
                          {day[band] ? "On" : "Off"}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            className="h-8 cursor-pointer rounded-[8px] border border-[#E2E8F0] px-2 text-xs font-semibold"
            onClick={() => {
              const next = defaultAvailabilityDays().map((day) => ({ ...day, overnight: false }));
              setDays(next);
              void persist({ days: next });
            }}
          >
            Available all week
          </button>
          <button
            type="button"
            className="h-8 cursor-pointer rounded-[8px] border border-[#E2E8F0] px-2 text-xs font-semibold"
            onClick={() => {
              const next = defaultAvailabilityDays().map((day) => ({
                ...day,
                morning: false,
                afternoon: false,
                evening: false,
                overnight: false,
              }));
              setDays(next);
              void persist({ days: next });
            }}
          >
            Clear all
          </button>
        </div>
        <div className="mt-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">Unavailable dates</div>
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              type="date"
              value={draftDate}
              onChange={(event) => setDraftDate(event.target.value)}
              className="h-8 rounded-[8px] border border-[#CBD5E1] px-2 text-xs"
            />
            <input
              type="text"
              value={draftNote}
              onChange={(event) => setDraftNote(event.target.value)}
              placeholder="Note (optional)"
              className="h-8 min-w-[160px] flex-1 rounded-[8px] border border-[#CBD5E1] px-2 text-xs"
            />
            <button
              type="button"
              className="h-8 cursor-pointer rounded-[8px] border border-[#E2E8F0] px-2 text-xs font-semibold"
              onClick={() => {
                if (!/^\d{4}-\d{2}-\d{2}$/.test(draftDate)) return;
                const next = [...unavailable.filter((item) => item.date !== draftDate), { date: draftDate, note: draftNote.trim() }];
                setUnavailable(next);
                setDraftDate("");
                setDraftNote("");
                void persist({ unavailableDates: next });
              }}
            >
              Add date
            </button>
          </div>
          <div className="mt-2 space-y-1">
            {unavailable.length ? (
              unavailable.map((item) => (
                <div key={item.date} className="flex items-center justify-between rounded-[8px] bg-[#F8FAFC] px-2 py-1 text-xs">
                  <span>
                    {item.date}
                    {item.note ? ` · ${item.note}` : ""}
                  </span>
                  <button
                    type="button"
                    className="cursor-pointer font-semibold text-[#B91C1C]"
                    onClick={() => {
                      const next = unavailable.filter((row) => row.date !== item.date);
                      setUnavailable(next);
                      void persist({ unavailableDates: next });
                    }}
                  >
                    Remove
                  </button>
                </div>
              ))
            ) : (
              <p className="text-xs text-[#64748B]">No one-off unavailable dates.</p>
            )}
          </div>
        </div>
        <div className="mt-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">Approved time off</div>
          {approvedTimeOff.length ? (
            <div className="mt-2 space-y-1">
              {approvedTimeOff.map((item) => (
                <div key={item.id} className="rounded-[8px] bg-[#F8FAFC] px-2 py-1 text-xs text-[#334155]">
                  {item.offType} · {item.startDate === item.endDate ? item.startDate : `${item.startDate} – ${item.endDate}`}
                  {item.allDay === false && item.startTime && item.endTime
                    ? ` · ${shortShiftRange(item.startTime, item.endTime)}`
                    : ""}
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-xs text-[#64748B]">None scheduled.</p>
          )}
        </div>
        {error ? <p className="mt-2 text-sm text-[#B91C1C]">{error}</p> : null}
        {saving ? <p className="mt-2 text-xs text-[#64748B]">Saving…</p> : null}
        <div className="mt-4 flex justify-end gap-2">
          {onAddTimeOff ? (
            <button type="button" onClick={() => onAddTimeOff(workerId)} className="mr-auto h-9 cursor-pointer rounded-[8px] border border-[#E2E8F0] px-3 text-sm font-semibold">
              Add time off
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              onSaved();
            }}
            className="h-9 cursor-pointer rounded-[8px] bg-[color:var(--brand-primary,#BC8B41)] px-3 text-sm font-semibold text-white"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

type TemplateRow = {
  id: string;
  name: string;
  scope_weeks: number;
  keep_workers: boolean;
  shiftCount: number;
  last_used_at: string | null;
};

export function ScheduleTemplatesModal({
  mode,
  start,
  end,
  onClose,
  onApplied,
}: {
  mode: "save" | "apply";
  start: string;
  end: string;
  onClose: () => void;
  onApplied: () => void;
}) {
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [name, setName] = useState("");
  const [keepWorkers, setKeepWorkers] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => {
    void fetch("/api/admin/scheduling/templates")
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as { templates?: TemplateRow[]; error?: string };
        if (!response.ok) throw new Error(data.error || "Failed to load templates.");
        setTemplates(data.templates ?? []);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Failed to load templates."));
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={mode === "save" ? "Save schedule template" : "Apply schedule template"}
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-lg rounded-[12px] bg-white p-5 shadow-2xl"
      >
        <h2 className="text-lg font-bold text-[#0F172A]">{mode === "save" ? "Save as template" : "Apply template"}</h2>
        {mode === "save" ? (
          <div className="mt-3 space-y-3">
            <label className="block text-sm">
              <span className="mb-1 block text-[#64748B]">Name</span>
              <input value={name} onChange={(event) => setName(event.target.value)} className="h-9 w-full rounded-[8px] border border-[#CBD5E1] px-2" />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={keepWorkers} onChange={(event) => setKeepWorkers(event.target.checked)} />
              Keep assigned workers
            </label>
          </div>
        ) : (
          <div className="mt-3 max-h-72 space-y-2 overflow-y-auto">
            {templates.length === 0 ? (
              <p className="text-sm text-[#64748B]">No templates yet. Save the current schedule as one.</p>
            ) : (
              templates.map((template) => (
                <div key={template.id} className="flex items-center justify-between rounded-[8px] border border-[#E2E8F0] px-3 py-2">
                  <div>
                    <b className="block text-sm text-[#0F172A]">{template.name}</b>
                    <span className="text-xs text-[#64748B]">
                      {template.scope_weeks} week{template.scope_weeks === 1 ? "" : "s"} · {template.shiftCount} shifts ·{" "}
                      {template.keep_workers ? "Keeps workers" : "Positions & times"}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setBusy(true);
                      setError(null);
                      void fetch("/api/admin/scheduling/templates", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "apply", templateId: template.id, start, keepWorkers: template.keep_workers }),
                      })
                        .then(async (response) => {
                          const data = (await response.json().catch(() => ({}))) as { error?: string };
                          if (!response.ok) throw new Error(data.error || "Apply failed.");
                          onApplied();
                        })
                        .catch((err: unknown) => setError(err instanceof Error ? err.message : "Apply failed."))
                        .finally(() => setBusy(false));
                    }}
                    className="h-8 cursor-pointer rounded-[8px] bg-[color:var(--brand-secondary,#012352)] px-2 text-xs font-semibold text-white"
                  >
                    Apply
                  </button>
                </div>
              ))
            )}
          </div>
        )}
        {error ? <p className="mt-2 text-sm text-[#B91C1C]">{error}</p> : null}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-9 cursor-pointer rounded-[8px] border border-[#E2E8F0] px-3 text-sm font-semibold">
            Close
          </button>
          {mode === "save" ? (
            <button
              type="button"
              disabled={busy || !name.trim()}
              onClick={() => {
                setBusy(true);
                setError(null);
                void fetch("/api/admin/scheduling/templates", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ name, start, end, keepWorkers }),
                })
                  .then(async (response) => {
                    const data = (await response.json().catch(() => ({}))) as { error?: string };
                    if (!response.ok) throw new Error(data.error || "Save failed.");
                    onApplied();
                  })
                  .catch((err: unknown) => setError(err instanceof Error ? err.message : "Save failed."))
                  .finally(() => setBusy(false));
              }}
              className="h-9 cursor-pointer rounded-[8px] bg-[color:var(--brand-primary,#BC8B41)] px-3 text-sm font-semibold text-white disabled:opacity-50"
            >
              Save template
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function ScheduleBudgetModal({
  budgets,
  weekStart,
  payrollTotal,
  onClose,
  onSaved,
}: {
  budgets: ScheduleWeeklyBudget[];
  weekStart: string;
  payrollTotal: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const first = budgets[0];
  const [facilityId, setFacilityId] = useState(first?.facilityId ?? "");
  const selected = useMemo(() => budgets.find((item) => item.facilityId === facilityId) ?? first, [budgets, facilityId, first]);
  const [amount, setAmount] = useState(selected?.weekAmount ?? selected?.weeklyBudgetAmount ?? 0);
  const [timezone, setTimezone] = useState(selected?.timezone ?? "America/New_York");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setAmount(selected?.weekAmount ?? selected?.weeklyBudgetAmount ?? 0);
    setTimezone(selected?.timezone ?? "America/New_York");
  }, [selected]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Weekly location budget"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md rounded-[12px] bg-white p-5 shadow-2xl"
      >
        <h2 className="text-lg font-bold text-[#0F172A]">Weekly budget</h2>
        <p className="mt-1 text-sm text-[#64748B]">Estimated payroll this range: ${Math.round(payrollTotal).toLocaleString("en-US")}</p>
        <label className="mt-3 block text-sm">
          <span className="mb-1 block text-[#64748B]">Location</span>
          <select value={facilityId} onChange={(event) => setFacilityId(event.target.value)} className="h-9 w-full rounded-[8px] border border-[#CBD5E1] px-2">
            {budgets.map((budget) => (
              <option key={budget.facilityId} value={budget.facilityId}>
                {budget.facilityName}
              </option>
            ))}
          </select>
        </label>
        <label className="mt-3 block text-sm">
          <span className="mb-1 block text-[#64748B]">Weekly budget</span>
          <input type="number" min={0} value={amount} onChange={(event) => setAmount(Number(event.target.value))} className="h-9 w-full rounded-[8px] border border-[#CBD5E1] px-2" />
        </label>
        <label className="mt-3 block text-sm">
          <span className="mb-1 block text-[#64748B]">IANA timezone</span>
          <input value={timezone} onChange={(event) => setTimezone(event.target.value)} className="h-9 w-full rounded-[8px] border border-[#CBD5E1] px-2" />
        </label>
        {error ? <p className="mt-2 text-sm text-[#B91C1C]">{error}</p> : null}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-9 cursor-pointer rounded-[8px] border border-[#E2E8F0] px-3 text-sm font-semibold">
            Cancel
          </button>
          <button
            type="button"
            disabled={!facilityId}
            onClick={() => {
              setError(null);
              void fetch("/api/admin/scheduling/budgets", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ facilityId, weekStart, amount, timezone }),
              })
                .then(async (response) => {
                  const data = (await response.json().catch(() => ({}))) as { error?: string };
                  if (!response.ok) throw new Error(data.error || "Save failed.");
                  onSaved();
                })
                .catch((err: unknown) => setError(err instanceof Error ? err.message : "Save failed."));
            }}
            className="h-9 cursor-pointer rounded-[8px] bg-[color:var(--brand-primary,#BC8B41)] px-3 text-sm font-semibold text-white"
          >
            Save budget
          </button>
        </div>
      </div>
    </div>
  );
}
