"use client";

import { Check, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  AVAILABILITY_BANDS,
  availabilityDateLabel,
  defaultAvailabilityDays,
} from "@/lib/scheduling/schedule-availability";
import type {
  ScheduleAvailabilityDay,
  ScheduleWorkerAvailability,
} from "@/lib/scheduling/employee-schedule";
import { useApplicantPortal } from "./ApplicantPortalProvider";

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAY_LABELS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

const times = {
  morning: "6a–12p",
  afternoon: "12p–6p",
  evening: "6p–12a",
  overnight: "12a–6a",
};
const filledButton =
  "inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50";
const field =
  "mt-1 block w-full min-w-0 rounded-lg border border-slate-300 p-2 text-sm font-normal";

export function WorkerAvailabilityPanel({
  onTimeOff,
}: {
  onTimeOff: () => void;
}) {
  const [saved, setSaved] = useState<ScheduleAvailabilityDay[]>([]);
  const { authHeaders } = useApplicantPortal();
  const [days, setDays] = useState<ScheduleAvailabilityDay[]>(
    defaultAvailabilityDays(),
  );
  const [unavailable, setUnavailable] = useState<
    Array<{ date: string; note: string }>
  >([]);
  const [draftDate, setDraftDate] = useState("");
  const [draftNote, setDraftNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);

  const save = useCallback(
    async (
      nextDays: ScheduleAvailabilityDay[],
      nextUnavailable: Array<{ date: string; note: string }>,
    ) => {
      setSaving(true);
      setError(null);
      try {
        const headers = await authHeaders();
        if (!headers) throw new Error("You need to sign in again.");
        const response = await fetch("/api/applicant-portal/availability", {
          method: "PUT",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({
            days: nextDays,
            unavailableDates: nextUnavailable,
          }),
        });
        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        if (!response.ok)
          throw new Error(payload.error || "Could not save availability.");
        setSaved(nextDays);
        setUnavailable(nextUnavailable);
        return true;
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Could not save availability.",
        );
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
        const response = await fetch("/api/applicant-portal/availability", {
          headers,
          cache: "no-store",
        });
        const payload = (await response
          .json()
          .catch(() => ({}))) as ScheduleWorkerAvailability & {
          error?: string;
        };
        if (!response.ok)
          throw new Error(payload.error || "Could not load availability.");
        if (cancelled) return;
        const weekly = defaultAvailabilityDays().map(
          (day) =>
            payload.days?.find((item) => item.weekday === day.weekday) ?? day,
        );
        setDays(weekly);
        setSaved(weekly);
        setUnavailable(
          (
            payload.unavailableDateNotes ??
            payload.unavailableDates?.map((date) => ({ date, note: null })) ??
            []
          ).map((item) => ({
            date: item.date,
            note: item.note ?? "",
          })),
        );
        setLoaded(true);
      } catch (err) {
        if (!cancelled)
          setError(
            err instanceof Error ? err.message : "Could not load availability.",
          );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authHeaders, attempt]);

  if (!loaded)
    return (
      <p role="status" className="mt-4 text-sm">
        {error ?? "Loading availability…"}
        {error && (
          <button
            type="button"
            className="ml-3 font-semibold text-[color:var(--brand-primary)] underline"
            onClick={() => {
              setError(null);
              setAttempt((value) => value + 1);
            }}
          >
            Try again
          </button>
        )}
      </p>
    );
  const dirty = days.some((day, i) =>
    AVAILABILITY_BANDS.some((band) => day[band] !== saved[i][band]),
  );
  return (
    <section className="mt-4 space-y-4 text-sm text-slate-900">
      <p className="text-slate-500">
        Tell your scheduler when you can usually work. Shifts already on your
        schedule don’t change. Need a specific day off? Use{" "}
        <button
          type="button"
          className="font-semibold text-[color:var(--brand-primary)] hover:underline"
          onClick={onTimeOff}
        >
          Time off
        </button>
        .
      </p>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      <div className="grid items-start gap-4 @min-[1100px]/worker:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="min-w-0 rounded-[10px] border border-slate-200 bg-white">
          <header className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
            <h2 className="font-bold">Weekly availability</h2>
            <span
              role="status"
              className={
                dirty
                  ? "rounded-full bg-amber-50 px-2 py-1 text-xs text-amber-800"
                  : "text-xs text-slate-500"
              }
            >
              {saving ? "Saving…" : dirty ? "Unsaved changes" : "Saved"}
            </span>
          </header>
          <div className="overflow-x-auto">
            <table className="worker-availability w-full text-center text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="pl-5 text-left">Day</th>
                  {AVAILABILITY_BANDS.map((band) => (
                    <th key={band} className="px-2 py-3 capitalize">
                      {band}
                      <span className="block font-normal normal-case text-slate-500">
                        {times[band]}
                      </span>
                    </th>
                  ))}
                  <th>
                    <span className="sr-only">Status</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {WEEKDAY_ORDER.map((weekday, i) => {
                  const day = days[weekday];
                  const label = WEEKDAY_LABELS[i];
                  return (
                    <tr key={weekday} className="border-t border-slate-100">
                      <th
                        scope="row"
                        className="pl-5 pr-2 text-left font-semibold"
                      >
                        {label}
                      </th>
                      {AVAILABILITY_BANDS.map((band) => (
                        <td key={band} className="py-2">
                          <button
                            type="button"
                            disabled={saving}
                            aria-label={label + " " + band}
                            aria-pressed={day[band]}
                            className="inline-grid size-[34px] cursor-pointer place-items-center rounded-[9px] border border-slate-300 text-white hover:border-[color:var(--brand-checkbox,var(--brand-primary))] aria-pressed:border-[color:var(--brand-checkbox,var(--brand-primary))] aria-pressed:bg-[color:var(--brand-checkbox,var(--brand-primary))]"
                            onClick={() =>
                              setDays(
                                days.map((item) =>
                                  item.weekday === weekday
                                    ? { ...item, [band]: !item[band] }
                                    : item,
                                ),
                              )
                            }
                          >
                            {day[band] && <Check size={15} aria-hidden />}
                            <span aria-hidden="true" className="worker-band-label hidden capitalize">
                              {band}
                              <small className="block">{times[band]}</small>
                            </span>
                          </button>
                        </td>
                      ))}
                      <td className="px-3 text-slate-500">
                        {AVAILABILITY_BANDS.some((band) => day[band])
                          ? "Available"
                          : "Unavailable"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <footer className="flex justify-end gap-2 border-t border-slate-100 p-2 sm:p-4">
            <button
              type="button"
              disabled={!dirty || saving}
              className="rounded-lg border border-[color:var(--brand-primary)] px-2 py-2 text-xs font-semibold text-[color:var(--brand-primary)] disabled:opacity-50"
              onClick={() => setDays(saved)}
            >
              Discard changes
            </button>
            <button
              type="button"
              disabled={!dirty || saving}
              className={filledButton + " bg-[color:var(--brand-primary)]"}
              onClick={() => void save(days, unavailable)}
            >
              Save availability
            </button>
          </footer>
        </div>
        <div className="min-w-0 rounded-[10px] border border-slate-200 bg-white p-5">
          <h2 className="font-bold">Unavailable dates</h2>
          <form
            className="my-4 flex flex-col gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const next = [
                ...unavailable.filter((item) => item.date !== draftDate),
                { date: draftDate, note: draftNote.trim() },
              ];
              if (await save(saved, next)) {
                setDraftDate("");
                setDraftNote("");
              }
            }}
          >
            <label className="block text-xs font-semibold">
              Date
              <input
                className={field}
                required
                disabled={saving}
                type="date"
                value={draftDate}
                onChange={(e) => setDraftDate(e.target.value)}
              />
            </label>
            <label className="block text-xs font-semibold">
              Note (optional)
              <input
                className={field}
                disabled={saving}
                placeholder="e.g. school event"
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
              />
            </label>
            <button
              type="submit"
              disabled={saving}
              className={filledButton + " ml-auto w-fit bg-[color:var(--brand-secondary)]"}
            >
              <Plus size={15} aria-hidden />
              Add unavailable date
            </button>
          </form>
          {!unavailable.length && (
            <p className="py-4 text-center text-slate-500">
              No one-off dates yet.
            </p>
          )}
          {unavailable.map((item) => (
            <div
              key={item.date}
              className="flex items-center justify-between gap-2 border-t border-slate-100 py-3"
            >
              <div className="min-w-0">
                <time dateTime={item.date} className="font-semibold">
                  {availabilityDateLabel(item.date)}, {item.date.slice(0, 4)}
                </time>
                <p className="break-words text-xs text-slate-500">
                  {item.note || "All day"}
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                className="text-xs font-semibold text-[color:var(--brand-primary)]"
                onClick={() =>
                  void save(
                    saved,
                    unavailable.filter((row) => row.date !== item.date),
                  )
                }
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
