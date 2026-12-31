"use client";

import { Plus, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState, useRef } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { applicationPath } from "@/lib/tenant/with-tenant";
import { easternTimeString, easternDateString, addEasternDays } from "@/lib/datetime/eastern";
import type { WorkerMonthSchedulePayload } from "@/lib/applicant-portal/load-worker-month-schedule";
import { useWorkerPortalData } from "./useWorkerPortalData";
import { useApplicantPortal } from "./ApplicantPortalProvider";
import {
  getAttendanceDaySummary,
  getAttendanceMonthOptions,
  scheduledWork,
  formatDecimalHours,
} from "./worker-dashboard-utils";
import { WORKER_PORTAL_PAGE_PAD_CLASS } from "./worker-schedule-typography";
import type { AttendanceLog } from "./types";
import { formatDateOnly, formatTimeRange } from "./format";

const card =
  "min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-900 sm:p-5";
const field =
  "mt-1 block w-full min-w-0 rounded-lg border border-slate-300 p-2 font-normal focus:border-[color:var(--brand-primary)]";
const actionButton = "rounded-lg px-4 py-2 font-semibold text-white disabled:opacity-50";
const secondary = actionButton + " bg-[color:var(--brand-secondary)]";
const primary = actionButton + " bg-[color:var(--brand-button,var(--brand-primary))]";
const link = "text-sm font-semibold text-[color:var(--brand-primary)] hover:underline";

type Correction = {
  id: string;
  status: string;
  start_date: string;
  reason: string;
  notes: string | null;
  review_notes: string | null;
};
type Period = {
  id: string;
  period_start: string;
  period_end: string;
  status: string;
  review_notes?: string;
  submitted_at?: string;
  reviewed_at?: string;
  entries: {
    id: string;
    work_date: string;
    clock_in: string;
    clock_out: string | null;
    regular_minutes: number;
    overtime_minutes: number;
    break_minutes: number;
  }[];
};

function useTimeAction() {
  const { session, authHeaders } = useApplicantPortal();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function post(path: string, body: object) {
    setBusy(true);
    setError("");
    try {
      const headers = await authHeaders();
      if (!headers) throw new Error("Sign in again to continue.");
      const response = await fetch("/api/v1/" + path + "?scope=me", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error("Unable to submit. Check your details and try again.");
      await queryClient.invalidateQueries({
        queryKey: ["worker-portal", session?.applicant.tenantId, session?.applicant.id],
      });
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Submission failed.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, post, clearError: () => setError("") };
}

const reasons = [
  "Forgot to clock in",
  "Forgot to clock out",
  "Device or app issue",
  "Worked past scheduled end",
  "Break not recorded",
  "Other",
];

function punchTime(value: string) {
  const match = /^(\d{1,2}):(\d{2})\s*(am|pm)?$/i.exec(value.trim());
  if (!match) return "";
  let hour = Number(match[1]);
  if (Number(match[2]) > 59 || hour > 23) return "";
  if (match[3]) {
    if (hour < 1 || hour > 12) return "";
    hour = (hour % 12) + (match[3].toLowerCase() === "pm" ? 12 : 0);
  }
  return (hour % 12 || 12) + ":" + match[2] + (hour >= 12 ? " PM" : " AM");
}
function logTime(iso?: string | null) {
  return iso ? punchTime(easternTimeString(new Date(iso)).slice(0, 5)) : "";
}

function correctionDays(
  schedule: WorkerMonthSchedulePayload | undefined,
  logs: AttendanceLog[],
  today: string,
) {
  const remaining = [...logs];
  const rows = scheduledWork(schedule)
    .filter((s) => s.workDate <= today)
    .map((s) => {
      const candidates = remaining.filter((l) => l.attendance_date === s.workDate);
      const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
      const distance = (l: AttendanceLog) =>
        Math.abs(minutes(easternTimeString(new Date(l.clock_in_at))) - minutes(s.startTime));
      const log = candidates.sort((a, b) => distance(a) - distance(b))[0];
      if (log) remaining.splice(remaining.indexOf(log), 1);
      const start = logTime(log?.clock_in_at),
        end = logTime(log?.clock_out_at);
      const late = log && easternTimeString(new Date(log.clock_in_at)).slice(0, 5) > s.startTime.slice(0, 5);
      const early =
        log?.clock_out_at &&
        s.endTime > s.startTime &&
        easternTimeString(new Date(log.clock_out_at)).slice(0, 5) < s.endTime.slice(0, 5);
      const issue =
        !log && s.workDate < today
          ? "Missed punch"
          : log && !end && s.workDate < today
            ? "Missing clock-out"
            : late
              ? "Late clock-in"
              : early
                ? "Early clock-out"
                : "";
      return {
        key: "shift-" + s.id,
        date: s.workDate,
        label: [s.timeRange || s.startTime + " – " + s.endTime, s.facility].filter(Boolean).join(" · "),
        start,
        end,
        from: start || punchTime(s.startTime.slice(0, 5)),
        to: end || punchTime(s.endTime.slice(0, 5)),
        issue,
      };
    });
  for (const log of remaining) {
    const start = logTime(log.clock_in_at),
      end = logTime(log.clock_out_at);
    rows.push({
      key: "log-" + log.id,
      date: log.attendance_date,
      label: "Unscheduled work · " + start,
      start,
      end,
      from: start,
      to: end,
      issue: !end && log.attendance_date < today ? "Missing clock-out" : "",
    });
  }
  rows.push({
    key: "today",
    date: today,
    label: "Unscheduled work · no punch",
    start: "",
    end: "",
    from: "",
    to: "",
    issue: "",
  });
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

function useCorrectionForm(days: ReturnType<typeof correctionDays>) {
  const { busy, error, post, clearError } = useTimeAction();
  const dialog = useRef<HTMLDialogElement>(null);
  const [key, setKey] = useState("");
  const [validation, setValidation] = useState("");
  const [sent, setSent] = useState(false);
  const selected = days.find((day) => day.key === key);
  function open(id = "") {
    dialog.current?.querySelector("form")?.reset();
    setKey(id);
    setValidation("");
    clearError();
    setSent(false);
    dialog.current?.showModal();
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return setValidation("Choose which day to correct.");
    const form = new FormData(event.currentTarget);
    const read = (name: string) => String(form.get(name) ?? "").trim();
    const note = read("note"),
      start = read("start"),
      end = read("end");
    if (note.length < 4)
      return setValidation("Add a short note so your coordinator understands what happened.");
    if ((start && !punchTime(start)) || (end && !punchTime(end)))
      return setValidation("Enter times like 2:05 PM.");
    if (!start && !end) return setValidation("Enter the correct clock-in or clock-out time.");
    setValidation("");
    const requested = [start && "In " + punchTime(start), end && "Out " + punchTime(end)]
      .filter(Boolean)
      .join(" · ");
    const notes = [
      "Requested: " + requested,
      "Was: In " + (selected.start || "—") + " · Out " + (selected.end || "—"),
      "Shift: " + selected.label,
      note,
    ].join("\n");
    if (
      await post("worker-requests", {
        request_type: "time_adjustment",
        start_date: selected.date,
        end_date: selected.date,
        reason: read("reason"),
        notes,
      })
    ) {
      dialog.current?.close();
      setSent(true);
    }
  }
  return {
    open,
    sent,
    modal: (
      <dialog
        ref={dialog}
        aria-label="Request a punch correction"
        className="m-auto max-h-[90dvh] w-[min(94vw,35rem)] rounded-2xl shadow-2xl backdrop:bg-slate-900/10"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        onClick={(e) => {
          if (!busy && e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <form onSubmit={submit}>
          <header className="flex justify-between border-b border-slate-100 px-5 pt-4 pb-2">
            <div>
              <h2 className="text-lg font-semibold">Request a punch correction</h2>
              <p className="text-xs text-slate-500">Your coordinator reviews it in the Time clock.</p>
            </div>
            <button type="button" aria-label="Close" disabled={busy} onClick={() => dialog.current?.close()}>
              <X size={16} />
            </button>
          </header>
          <fieldset
            disabled={busy}
            className="grid min-w-0 gap-5 px-5 pt-3 pb-5 text-sm font-medium text-slate-700"
          >
            <label className="min-w-0">
              Which day?
              <select
                className={field}
                value={key}
                onChange={(e) => {
                  setKey(e.target.value);
                  setValidation("");
                }}
              >
                <option value="">Choose a day…</option>
                {days.map((day) => (
                  <option key={day.key} value={day.key}>
                    {formatDateOnly(day.date + "T12:00:00Z")} · {day.label}
                  </option>
                ))}
              </select>
            </label>
            <div key={key} className="grid gap-3 sm:grid-cols-2">
              <label>
                Correct clock-in
                <input
                  name="start"
                  className={field}
                  defaultValue={selected?.from}
                  placeholder="e.g. 6:00 AM"
                />
              </label>
              <label>
                Correct clock-out
                <input name="end" className={field} defaultValue={selected?.to} placeholder="e.g. 2:05 PM" />
              </label>
            </div>
            <label>
              Reason
              <select name="reason" className={field}>
                {reasons.map((reason) => (
                  <option key={reason}>{reason}</option>
                ))}
              </select>
            </label>
            <label>
              Note for your coordinator (required)
              <textarea
                name="note"
                aria-required="true"
                maxLength={2000}
                placeholder="What happened?"
                rows={3}
                className={field}
              />
            </label>
            {(validation || error) && (
              <p role="alert" className="text-red-700">
                {validation || error}
              </p>
            )}
          </fieldset>
          <footer className="flex justify-end gap-2 border-t border-slate-200 px-5 py-4 text-sm">
            <button
              type="button"
              className="rounded-lg border border-slate-200 px-4 py-2"
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </button>
            <button className={secondary} disabled={busy}>
              {busy ? "Sending…" : "Send request"}
            </button>
          </footer>
        </form>
      </dialog>
    ),
  };
}

export function WorkerCorrections() {
  const params = useSearchParams();
  const today = easternDateString(new Date());
  const range = "?start=" + easternDateString(addEasternDays(new Date(), -90)) + "&end=" + today;
  const history = useWorkerPortalData<{ requests: Correction[]; total?: number }>(
    "v1/worker-requests?scope=me&type=time_adjustment&limit=100",
  );
  const attendance = useWorkerPortalData<{ recent: AttendanceLog[] }>("attendance" + range);
  const schedule = useWorkerPortalData<WorkerMonthSchedulePayload>("schedule" + range);
  const days = correctionDays(schedule.data, attendance.data?.recent ?? [], today);
  const { open, sent, modal } = useCorrectionForm(days);
  const requests = history.data?.requests ?? [];
  const pending = requests.filter((r) => r.status === "pending");
  const fixes = days
    .filter(
      (day) =>
        day.issue &&
        !pending.some(
          (r) =>
            r.start_date === day.date &&
            (!r.notes?.includes("\nShift: ") || r.notes.includes("\nShift: " + day.label + "\n")),
        ),
    )
    .slice(0, 6);
  const empty = "py-3 text-center text-xs text-slate-500";
  return (
    <div className={WORKER_PORTAL_PAGE_PAD_CLASS + " space-y-3"}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Punch Corrections</h2>
          <p className="mt-1 text-sm text-slate-500">
            Ask your coordinator to fix a missed or wrong punch. Track their decision in your request history.
          </p>
        </div>
        <button
          className={
            secondary + " inline-flex items-center gap-2 text-sm"
          }
          onClick={() => open()}
        >
          <Plus size={15} />
          Request a correction
        </button>
      </header>
      {sent && (
        <p role="status" className="text-sm text-emerald-700">
          Correction submitted for review.
        </p>
      )}
      <div className="grid items-start gap-4 @min-[940px]/worker:grid-cols-[minmax(0,1fr)_minmax(17rem,21.25rem)]">
        <section className={card}>
          <header className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold">My requests</h3>
            {history.data && (
              <span className="text-xs text-slate-500">
                {history.data.total ?? requests.length} total · {pending.length} pending
              </span>
            )}
          </header>
          {history.isPending ? (
            <p className={empty}>Loading requests…</p>
          ) : history.isError ? (
            <button className={link} onClick={() => void history.refetch()}>
              Could not load requests. Retry
            </button>
          ) : !requests.length ? (
            <p className={empty}>No correction requests yet.</p>
          ) : (
            requests.map((item) => {
              const [requested, original, shift, ...note] = (item.notes ?? "").split("\n");
              const formatted =
                requested.startsWith("Requested: ") &&
                original?.startsWith("Was: ") &&
                shift?.startsWith("Shift: ");
              const waiting = item.status === "pending",
                approved = item.status === "approved";
              const status = waiting
                ? "Pending review"
                : approved
                  ? "Approved"
                  : item.status === "rejected"
                    ? "Not approved"
                    : item.status;
              const query = new URLSearchParams(params.toString());
              query.delete("view");
              query.set("tab", "timesheets");
              query.set("workDate", item.start_date);
              return (
                <article
                  key={item.id}
                  className="space-y-3 border-t border-slate-100 pt-4 [overflow-wrap:anywhere]"
                >
                  <div className="flex flex-wrap justify-between gap-2">
                    <strong>
                      {formatDateOnly(item.start_date + "T12:00:00Z")}
                      {formatted && " · " + shift.slice(7)}
                    </strong>
                    <span
                      className={
                        "rounded-full px-2 py-1 text-xs " +
                        (waiting
                          ? "bg-amber-50 text-amber-800"
                          : approved
                            ? "bg-green-50 text-green-800"
                            : "bg-red-50 text-red-800")
                      }
                    >
                      {status}
                    </span>
                  </div>
                  <dl className="grid gap-2 sm:grid-cols-3">
                    {formatted && (
                      <>
                        <div>
                          <dt className="text-xs text-slate-500">Requested</dt>
                          <dd>{requested.slice(11)}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-slate-500">Was</dt>
                          <dd>{original.slice(5)}</dd>
                        </div>
                      </>
                    )}
                    <div>
                      <dt className="text-xs text-slate-500">Reason</dt>
                      <dd>{item.reason}</dd>
                    </div>
                  </dl>
                  <p className="whitespace-pre-wrap">{formatted ? note.join("\n") : item.notes}</p>
                  <p className="rounded-lg bg-slate-50 p-3 text-xs">
                    {waiting ? "Waiting for your coordinator." : item.review_notes || status}
                  </p>
                  <Link
                    className={link}
                    href={applicationPath(
                      "/application/applicant-dashboard/schedule?" + query,
                      params.get("tenant"),
                    )}
                  >
                    Open timesheet
                  </Link>
                </article>
              );
            })
          )}
        </section>
        <aside className="space-y-4">
          <section className={card}>
            <h3 className="font-semibold">Punches that may need a fix</h3>
            {attendance.isError || schedule.isError || history.isError ? (
              <button
                className={link}
                onClick={() => {
                  void attendance.refetch();
                  void schedule.refetch();
                  void history.refetch();
                }}
              >
                Could not check punches. Retry
              </button>
            ) : attendance.isPending || schedule.isPending || history.isPending ? (
              <p className={empty}>Checking punches…</p>
            ) : fixes.length ? (
              fixes.map((day) => (
                <div key={day.key} className="flex items-center justify-between gap-2">
                  <div>
                    {formatDateOnly(day.date + "T12:00:00Z")}
                    <p className="text-xs text-slate-500">
                      {day.issue} · {day.label}
                    </p>
                  </div>
                  <button className={link} onClick={() => open(day.key)}>
                    Fix
                  </button>
                </div>
              ))
            ) : (
              <p className={empty}>Everything looks right.</p>
            )}
          </section>
          <section className={card}>
            <h3 className="font-semibold">How it works</h3>
            <ol className="list-decimal pl-5 text-xs leading-5 text-slate-600">
              <li>You send the correct times and a reason.</li>
              <li>Your coordinator reviews the request.</li>
              <li>You get a notification when they decide. Check My requests for their response.</li>
            </ol>
          </section>
        </aside>
      </div>
      {modal}
    </div>
  );
}
export function WorkerAttendanceHistory() {
  const options = getAttendanceMonthOptions();
  const [month, setMonth] = useState(options[0].value);
  const [year, m] = month.split("-").map(Number);
  const end = new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10);
  const range = "?start=" + month + "-01&end=" + end;
  const attendance = useWorkerPortalData<{ recent: AttendanceLog[] }>("attendance" + range);
  const schedule = useWorkerPortalData<WorkerMonthSchedulePayload>("schedule" + range);
  const logs = attendance.data?.recent ?? [];
  const today = easternDateString(new Date());
  const [selection, setSelection] = useState("");
  const shifts = scheduledWork(schedule.data);
  const corrections = correctionDays(schedule.data, logs, today);
  const { open, sent, modal } = useCorrectionForm(corrections);
  const monthLabel = options.find((o) => o.value === month)?.label + " " + year;
  const days = Array.from({ length: Number(end.slice(-2)) }, (_, i) => {
    const date = month + "-" + String(i + 1).padStart(2, "0");
    const work = shifts
      .filter((s) => s.workDate === date)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
    const punches = logs
      .filter((l) => l.attendance_date === date)
      .sort((a, b) => a.clock_in_at.localeCompare(b.clock_in_at));
    const off = schedule.data?.timeOff?.some(
      (t) => t.status === "approved" && t.allDay && t.startDate <= date && date <= t.endDate,
    );
    const first = work[0],
      punch = punches[0];
    const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
    const late =
      first && punch ? minutes(easternTimeString(new Date(punch.clock_in_at))) - minutes(first.startTime) : 0;
    const status = off
      ? "Time off"
      : first && punch
        ? late > 0
          ? "Late"
          : "Present"
        : first && date < today
          ? "Absent"
          : date === today
            ? "Today"
            : first
              ? "Scheduled"
              : "";
    const label =
      status === "Late"
        ? "Late " + late + "m"
        : status === "Present"
          ? logTime(punch.clock_in_at)
          : status === "Scheduled"
            ? punchTime(first.startTime.slice(0, 5))
            : status || logTime(punch?.clock_in_at);
    const tone =
      status === "Present"
        ? "bg-emerald-50 border-emerald-200 text-emerald-900"
        : status === "Late"
          ? "bg-amber-50 border-amber-200 text-amber-900"
          : status === "Absent"
            ? "bg-red-50 border-red-200 text-red-800"
            : status === "Time off"
              ? "bg-blue-50 border-blue-200 text-blue-800"
              : first || punch || date === today
                ? "border-slate-200"
                : "border-dashed border-slate-200 bg-slate-50 text-slate-400";
    const heading = new Date(date + "T12:00:00Z").toLocaleDateString("en-US", {
      timeZone: "UTC",
      weekday: "long",
      month: "short",
      day: "numeric",
    });
    return { date, work, punches, status, label, tone, heading, late };
  });
  const issues = days.filter((day) => day.status === "Late" || day.status === "Absent");
  const selected =
    days.find((day) => day.date === selection) ??
    days.find((day) => day.date === today) ??
    issues[0] ??
    days[0];
  const counted = days.filter((day) => ["Present", "Late", "Absent"].includes(day.status));
  const summary = getAttendanceDaySummary(
    logs,
    new Date(),
    month,
    new Set(counted.map((day) => day.date)),
    shifts,
  );
  const startOffset = (new Date(Date.UTC(year, m - 1, 1)).getUTCDay() + 6) % 7;
  const loading = attendance.isPending || schedule.isPending;
  return (
    <div className={WORKER_PORTAL_PAGE_PAD_CLASS + " space-y-3"}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Attendance</h2>
          <p className="mt-1 text-sm text-slate-500">
            Your attendance for scheduled shifts. Days off and approved time off are not counted against you.
          </p>
        </div>
        <select
          aria-label="Attendance month"
          className="w-full min-h-11 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm sm:w-auto sm:min-h-0"
          value={month}
          onChange={(e) => {
            setSelection("");
            setMonth(e.target.value);
          }}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label} {o.value.slice(0, 4)}
            </option>
          ))}
        </select>
      </header>
      {attendance.isError || schedule.isError ? (
        <button
          className={link}
          onClick={() => {
            void attendance.refetch();
            void schedule.refetch();
          }}
        >
          Could not load attendance. Retry
        </button>
      ) : loading ? (
        <p role="status">Loading attendance…</p>
      ) : (
        <div className="grid items-start gap-4 @min-[940px]/worker:grid-cols-[minmax(0,1fr)_minmax(17rem,21.25rem)]">
          <div className="min-w-0 space-y-4">
            <section className={card}>
              <header className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">{monthLabel}</h3>
                <div className="flex flex-wrap gap-1 text-xs max-sm:w-full max-sm:justify-center max-sm:[&>span]:flex-auto max-sm:[&>span]:text-center max-sm:[&>span]:px-1">
                  <span className="rounded-full bg-emerald-50 px-2 py-1 text-emerald-800">Present</span>
                  <span className="rounded-full bg-amber-50 px-2 py-1 text-amber-800">Late</span>
                  <span className="rounded-full bg-red-50 px-2 py-1 text-red-700">Absent</span>
                  <span className="rounded-full bg-blue-50 px-2 py-1 text-blue-700">Time off</span>
                </div>
              </header>
              <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name) => (
                  <div
                    key={name}
                    className="pb-1 text-center text-[10px] font-semibold uppercase text-slate-500"
                  >
                    {name}
                  </div>
                ))}
                {days.map((day, i) => (
                  <button
                    key={day.date}
                    aria-label={day.heading + " " + day.label}
                    aria-pressed={day === selected}
                    onClick={() => setSelection(day.date)}
                    style={i === 0 ? { gridColumnStart: startOffset + 1 } : undefined}
                    className={
                      "relative flex min-h-11 min-w-0 flex-col items-center max-sm:justify-center rounded-lg border p-1 text-xs aria-pressed:ring-2 aria-pressed:ring-[color:var(--brand-secondary)] sm:min-h-16 sm:items-start sm:p-2 " +
                      day.tone
                    }
                  >
                    <strong>{i + 1}</strong>
                    <span className="hidden max-w-full truncate text-[10px] sm:block">{day.label}</span>
                    {day.label && <span className="absolute bottom-1 size-1 rounded-full bg-current sm:hidden" />}
                  </button>
                ))}
              </div>
            </section>
            <section className={card}>
              <header className="flex flex-wrap items-center justify-between gap-1">
                <h3 className="font-semibold">Late and absent</h3>
                <span className="text-xs text-slate-500">
                  {issues.length} in {monthLabel}
                </span>
              </header>
              {sent && <p role="status">Correction submitted for review.</p>}
              {!issues.length ? (
                <p className="py-3 text-center text-xs text-slate-500">No late or absent days. Nice work.</p>
              ) : (
                issues.map((day) => (
                  <div
                    key={day.date}
                    className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs"
                  >
                    <button className="text-left font-semibold" onClick={() => setSelection(day.date)}>
                      {day.heading}
                    </button>
                    <div>
                      Scheduled
                      <br />
                      {day.work[0].timeRange}
                    </div>
                    <div>
                      Actual
                      <br />
                      {day.punches.length
                        ? logTime(day.punches[0].clock_in_at) +
                          " – " +
                          (logTime(day.punches[0].clock_out_at) || "—")
                        : "No punch"}
                    </div>
                    <span className={"rounded-full px-2 py-1 " + day.tone}>{day.label}</span>
                    <button className={link} onClick={() => open("shift-" + day.work[0].id)}>
                      Request correction
                    </button>
                  </div>
                ))
              )}
            </section>
          </div>
          <aside className="grid min-w-0 items-start gap-4 @min-[660px]/worker:grid-cols-2 @min-[940px]/worker:grid-cols-1">
            <section className={card + " @container/summary"}>
              <h3 className="font-semibold">Attendance Summary</h3>
              <div className="flex items-center gap-3 @min-[300px]/summary:gap-4">
                <div
                  className="grid size-[108px] shrink-0 place-items-center rounded-full p-2 @min-[300px]/summary:size-32 @min-[300px]/summary:p-3"
                  style={{
                    background: summary.expectedDays
                      ? "conic-gradient(#10b981 " + summary.pct + "%, #e2e8f0 0)"
                      : "#e2e8f0",
                  }}
                >
                  <div className="flex size-full flex-col items-center justify-center rounded-full bg-white">
                    <strong className="text-xl">{summary.expectedDays ? summary.pct + "%" : "—"}</strong>
                    <span className="text-center text-[10px]! leading-tight text-slate-500">Attendance Rate</span>
                  </div>
                </div>
                <div className="min-w-0 flex-1 space-y-2 text-xs tabular-nums text-slate-500">
                  <p>
                    <strong className="mr-1 text-base text-slate-900 @max-[300px]/summary:block">
                      {summary.daysPresent} / {summary.expectedDays}
                    </strong>{" "}
                    Days Present
                  </p>
                  <p>
                    <strong className="mr-1 text-base text-amber-600">{summary.daysLate}</strong> Late
                  </p>
                  <p>
                    <strong className="mr-1 text-base text-red-600">{summary.daysAbsent}</strong> Absent
                  </p>
                </div>
              </div>
              <p className="text-xs text-slate-500">
                Attendance rate = days present (including late) ÷ scheduled days, excluding approved time off
                ({days.filter((day) => day.status === "Time off").length} this month).
              </p>
            </section>
            <section className={card} aria-live="polite">
              <header className="flex flex-wrap items-center justify-between gap-1">
                <h3 className="font-semibold">{selected.heading}</h3>
                {selected.status && (
                  <span className={"rounded-full px-2 py-1 text-xs " + selected.tone}>{selected.status}</span>
                )}
              </header>
              <dl className="divide-y divide-slate-100 text-xs">
                {[
                  ["Scheduled", selected.work.map((s) => s.timeRange).join(", ")],
                  [
                    "Where",
                    selected.work
                      .map((s) =>
                        [s.clientName, s.facility, s.department, s.title].filter(Boolean).join(" › "),
                      )
                      .join(", "),
                  ],
                  ["Clock in", selected.punches.map((p) => logTime(p.clock_in_at)).join(", ")],
                  ["Clock out", selected.punches.map((p) => logTime(p.clock_out_at) || "—").join(", ")],
                ].map(([name, value]) => (
                  <div key={name} className="grid grid-cols-[5rem_1fr] gap-2 py-2">
                    <dt className="text-slate-500">{name}</dt>
                    <dd className="font-medium [overflow-wrap:anywhere] max-sm:text-right">{value || "—"}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </aside>
        </div>
      )}
      {modal}
    </div>
  );
}
export function useWorkerPeriods() {
  const now = new Date();
  return useWorkerPortalData<{ timesheets: Period[] }>(
    "v1/timesheets?scope=me&period_start=" +
      easternDateString(addEasternDays(now, -90)) +
      "&period_end=" +
      easternDateString(now) +
      "&limit=100",
  );
}

export function WorkerPeriods() {
  const periods = useWorkerPeriods();
  const [selected, setSelected] = useState("");
  const [sent, setSent] = useState(false);
  const detail = useWorkerPortalData<Period>(
    "v1/timesheets/" + encodeURIComponent(selected) + "?scope=me",
    !!selected,
  );
  const sheet = detail.data;
  const { post, error, busy } = useTimeAction();
  return (
    <section className={card + " mt-5"}>
      <h2 className="text-base font-bold">Timesheet review · Last 90 days</h2>
      {periods.isPending ? (
        <p>Loading periods…</p>
      ) : periods.isError ? (
        <button type="button" className={link} onClick={() => void periods.refetch()}>
          Period review unavailable. Retry
        </button>
      ) : periods.data.timesheets.length === 0 ? (
        <p>No timesheets to review.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {[...periods.data.timesheets].reverse().map((row) => (
            <button
              key={row.id}
              type="button"
              disabled={busy}
              aria-pressed={selected === row.id}
              onClick={() => {
                setSelected(row.id);
                setSent(false);
              }}
              className="worker-timesheet-period rounded-lg border border-slate-200 p-3 text-left aria-pressed:border-[color:var(--brand-primary)] aria-pressed:text-[color:var(--brand-primary)]"
            >
              {row.period_start} – {row.period_end}
              <span className="block text-xs font-semibold capitalize">
                {row.status === "rejected" ? "Sent back" : row.status}
              </span>
            </button>
          ))}
        </div>
      )}
      {sent && <p role="status">Timesheet submitted.</p>}
      {selected &&
        (detail.isPending ? (
          <p>Loading timesheet…</p>
        ) : detail.isError ? (
          <button type="button" onClick={() => void detail.refetch()}>
            Retry timesheet
          </button>
        ) : (
          sheet && (
            <div key={selected} className="worker-print-period space-y-3">
              <div className="flex flex-wrap justify-between gap-2">
                <strong>
                  {sheet.period_start} – {sheet.period_end}
                </strong>
                <button className={link + " print:hidden"} type="button" onClick={() => window.print()}>
                  Print / Save PDF
                </button>
              </div>
              {sheet.submitted_at && <p>Submitted · {new Date(sheet.submitted_at).toLocaleString()}</p>}
              {sheet.reviewed_at && <p>Reviewed · {new Date(sheet.reviewed_at).toLocaleString()}</p>}
              {sheet.review_notes && (
                <p className="rounded-lg bg-amber-50 p-3 text-amber-900">Reviewer · {sheet.review_notes}</p>
              )}
              {sheet.entries.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-2"
                >
                  <span>{entry.work_date}</span>
                  <span>
                    {entry.clock_out ? formatTimeRange(entry.clock_in, entry.clock_out) : "Missing clock out"}
                  </span>
                  <span>
                    {formatDecimalHours((entry.regular_minutes + entry.overtime_minutes) / 60)} h ·{" "}
                    {entry.break_minutes} min break
                  </span>
                </div>
              ))}
              <Link
                className={link + " inline-block"}
                href={applicationPath("/application/applicant-dashboard/schedule?tab=corrections")}
              >
                Request correction
              </Link>
              {["draft", "rejected"].includes(sheet.status) && (
                <form
                  className="space-y-3"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const data = new FormData(e.currentTarget);
                    if (
                      await post("timesheets/" + encodeURIComponent(selected) + "/submit", {
                        notes: String(data.get("reply") ?? "").trim(),
                      })
                    ) {
                      setSelected("");
                      setSent(true);
                    }
                  }}
                >
                  {sheet.status === "rejected" && (
                    <label className="block">
                      Reply to reviewer
                      <textarea name="reply" required maxLength={4000} className={field} />
                    </label>
                  )}
                  <label className="flex items-start gap-2">
                    <input required type="checkbox" className="mt-1 accent-[color:var(--brand-checkbox)]" />I
                    confirm that these hours and breaks are accurate.
                  </label>
                  {error && (
                    <p role="alert" className="text-red-700">
                      {error}
                    </p>
                  )}
                  <button
                    disabled={busy || !sheet.entries.length || sheet.entries.some((e) => !e.clock_out)}
                    className={primary}
                    type="submit"
                  >
                    Submit timesheet
                  </button>
                </form>
              )}
            </div>
          )
        ))}
    </section>
  );
}
