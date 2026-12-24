"use client";

import { useCallback, useEffect, useState } from "react";
import { AVAILABILITY_BANDS, defaultAvailabilityDays } from "@/lib/scheduling/schedule-availability";
import type { ScheduleAvailabilityDay, ScheduleWorkerAvailability } from "@/lib/scheduling/employee-schedule";
import { useApplicantPortal } from "./ApplicantPortalProvider";

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function WorkerAvailabilityPanel() {
  const { authHeaders } = useApplicantPortal();
  const [days, setDays] = useState<ScheduleAvailabilityDay[]>(defaultAvailabilityDays());
  const [unavailable, setUnavailable] = useState<Array<{ date: string; note: string }>>([]);
  const [draftDate, setDraftDate] = useState("");
  const [draftNote, setDraftNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const save = useCallback(
    async (nextDays: ScheduleAvailabilityDay[], nextUnavailable: Array<{ date: string; note: string }>) => {
      setSaving(true);
      setError(null);
      try {
        const headers = await authHeaders();
        if (!headers) throw new Error("You need to sign in again.");
        const response = await fetch("/api/applicant-portal/availability", {
          method: "PUT",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ days: nextDays, unavailableDates: nextUnavailable }),
        });
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        if (!response.ok) throw new Error(payload.error || "Could not save availability.");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not save availability.");
      } finally {
        setSaving(false);
      }
    },
    [authHeaders],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const headers = await authHeaders();
        if (!headers) throw new Error("You need to sign in again.");
        const response = await fetch("/api/applicant-portal/availability", { headers, cache: "no-store" });
        const payload = (await response.json().catch(() => ({}))) as ScheduleWorkerAvailability & { error?: string };
        if (!response.ok) throw new Error(payload.error || "Could not load availability.");
        if (cancelled) return;
        setDays(payload.days?.length ? payload.days : defaultAvailabilityDays());
        setUnavailable(
          (payload.unavailableDateNotes ?? payload.unavailableDates?.map((date) => ({ date, note: null })) ?? []).map((item) => ({
            date: item.date,
            note: item.note ?? "",
          })),
        );
        setLoaded(true);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load availability.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authHeaders]);

  return (
    <section className="mt-5 rounded-[12px] border border-[#E5E7EB] bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-bold text-[#012352]">Availability</h2>
          <p className="mt-1 text-[13px] text-[#64748B]">
            Changes apply immediately and feed the scheduler. A day with nothing ticked is unavailable.
          </p>
        </div>
        {saving ? <span className="text-[12px] text-[#64748B]">Saving…</span> : null}
      </div>
      {error ? <p className="mt-2 text-sm text-[#B91C1C]">{error}</p> : null}
      {!loaded && !error ? <p className="mt-3 text-sm text-[#64748B]">Loading availability…</p> : null}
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
                <td className="px-1 py-1 text-left capitalize">{band}</td>
                {WEEKDAY_ORDER.map((weekday) => {
                  const day = days.find((item) => item.weekday === weekday) ?? defaultAvailabilityDays()[weekday];
                  return (
                    <td key={`${band}-${weekday}`} className="px-1 py-1">
                      <button
                        type="button"
                        aria-pressed={day[band]}
                        onClick={() => {
                          const next = days.map((item) => (item.weekday === weekday ? { ...item, [band]: !item[band] } : item));
                          setDays(next);
                          void save(next, unavailable);
                        }}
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
      <div className="mt-3 flex flex-wrap gap-2">
        <input type="date" value={draftDate} onChange={(event) => setDraftDate(event.target.value)} className="h-8 rounded-[8px] border border-[#CBD5E1] px-2 text-xs" />
        <input
          type="text"
          value={draftNote}
          onChange={(event) => setDraftNote(event.target.value)}
          placeholder="Note, e.g. Family trip"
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
            void save(days, next);
          }}
        >
          Add unavailable date
        </button>
      </div>
      <div className="mt-2 space-y-1">
        {unavailable.map((item) => (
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
                void save(days, next);
              }}
            >
              Remove
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
