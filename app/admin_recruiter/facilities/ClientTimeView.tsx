"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { addEasternDays, easternDateString, easternWeekdayIndex } from "@/lib/datetime/eastern";
import type { ClientClockRow, ClientTimeData, ClientTimesheetRow, ClientTimeView as View } from "@/lib/facilities/client-time-contract";

const button = "rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-[#012352] disabled:cursor-not-allowed disabled:opacity-50";
const input = "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900";
const labels = { "clock-ins": "Clock-ins", timesheets: "Timesheets", approvals: "Approvals" };
const statusLabel = (status: string) => (({ on_shift: "On shift", on_break: "On break", completed: "Completed", not_clocked_in: "Not clocked in" } as Record<string, string>)[status] ?? status[0].toUpperCase() + status.slice(1));
const hours = (minutes: number) => `${(Number(minutes) / 60).toFixed(2)} h`;
const clock = (value: string | null) => value ? new Date(value).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—";
const rowKey = (row: ClientTimesheetRow) => `${row.timesheet_id}:${row.facility_id}`;
function initialFilters(view: View) {
  const now = new Date();
  const day = easternWeekdayIndex(now);
  const monday = addEasternDays(now, day === 0 ? -6 : 1 - day);
  return { start: easternDateString(view === "clock-ins" ? now : monday), end: easternDateString(view === "clock-ins" ? now : addEasternDays(monday, 6)), facilityId: "", search: "", status: view === "approvals" ? "submitted" : "" };
}

export default function ClientTimeView({ view }: { view: View }) {
  const [filters, setFilters] = useState(() => initialFilters(view));
  const [query, setQuery] = useState(() => ({ ...initialFilters(view), page: 1 }));
  const [data, setData] = useState<ClientTimeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [selectedKey, setSelectedKey] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const selected = (data?.records as ClientTimesheetRow[] | undefined)?.find(row => rowKey(row) === selectedKey);
  const load = useCallback(async () => {
    const current = ++generation.current;
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setLoading(true); setError("");
    const params = new URLSearchParams({ page: String(query.page), limit: "25" });
    for (const [key, value] of Object.entries(query)) if (key !== "page" && value) params.set(key, String(value));
    try {
      const response = await fetch(`/api/admin/facility-portal/time/${view}?${params}`, { cache: "no-store", signal: AbortSignal.any([request.signal, AbortSignal.timeout(15000)]) });
      const payload = await response.json();
      if (current !== generation.current || request.signal.aborted) return;
      if (!response.ok) throw new Error(payload.error || "Could not load Time records.");
      setData(payload);
      setSelectedKey(previous => payload.records.some((row: ClientTimesheetRow) => rowKey(row) === previous) ? previous : "");
    } catch (failure) {
      if (current !== generation.current || request.signal.aborted) return;
      setData(null); setSelectedKey("");
      setError(failure instanceof Error && failure.name !== "TimeoutError" ? failure.message : "Loading took too long. Try again.");
    } finally { if (current === generation.current && !request.signal.aborted) setLoading(false); }
  }, [query, view]);
  useEffect(() => {
    void load();
    const refresh = () => { if (!pending.current && document.visibilityState !== "hidden") void load(); };
    const invalidate = () => { ++generation.current; controller.current?.abort(); };
    window.addEventListener("focus", refresh); document.addEventListener("visibilitychange", refresh);
    const interval = window.setInterval(refresh, 30000);
    return () => { invalidate(); window.clearInterval(interval); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [load]);

  function apply(event: FormEvent) {
    event.preventDefault(); setSelectedKey(""); setNotes(""); setMessage(""); setQuery({ ...filters, page: 1 });
  }
  async function review(row: ClientTimesheetRow, decision: "approve" | "reject") {
    if (!row.can_review || pending.current || (decision === "reject" && !notes.trim())) return;
    pending.current = true; ++generation.current; controller.current?.abort();
    setSaving(true); setLoading(false); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/admin/facility-portal/time/timesheets/${encodeURIComponent(row.timesheet_id)}/${decision}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(15000),
        body: JSON.stringify({ expectedUpdatedAt: row.sheet_updated_at, ...(notes.trim() ? { notes: notes.trim() } : {}) }),
      });
      const payload = await response.json();
      if (!response.ok) {
        if (response.status === 403) { setData(null); setSelectedKey(""); }
        if (response.status === 409) await load();
        throw new Error(payload.error || "Could not save this decision.");
      }
      if (payload.id !== row.timesheet_id || payload.status !== (decision === "approve" ? "approved" : "rejected")) throw new Error("The decision was not confirmed. Refresh before trying again.");
      setSelectedKey(""); setNotes(""); setMessage(decision === "approve" ? "Timesheet approved." : "Timesheet returned for correction.");
      await load();
    } catch (failure) {
      setError(failure instanceof Error && failure.name !== "TimeoutError" ? failure.message : "Saving took too long. Refresh to check whether the decision completed.");
    } finally { pending.current = false; setSaving(false); }
  }

  const clockView = view === "clock-ins";
  const statuses = clockView ? ["on_shift", "on_break", "completed", "not_clocked_in"] : ["draft", "submitted", "approved", "rejected"];
  const summary = data?.summary;
  const summaries = clockView ? [["On shift", summary?.onShift ?? 0], ["On break", summary?.onBreak ?? 0], ["Completed", summary?.completed ?? 0], ["Not clocked in", summary?.notClockedIn ?? 0]]
    : [["Regular hours", hours(summary?.regularMinutes ?? 0)], ["Overtime hours", hours(summary?.overtimeMinutes ?? 0)], ["Submitted", summary?.submitted ?? 0], ["Approved", summary?.approved ?? 0]];
  return <main className="space-y-5 bg-slate-50 p-4 text-slate-900 sm:p-8">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-semibold text-[#012352]">{labels[view]}</h1>
      <p className="mt-2 text-sm text-slate-600">Time records for your assigned facilities. Dates and clock times use Eastern Time.</p></div>
      <button className={button} disabled={saving || loading} onClick={() => void load()}>Refresh</button></div>
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error} <button className="underline" disabled={saving} onClick={() => void load()}>Retry</button></div>}
    {message && <p role="status" className="text-sm text-green-800">{message}</p>}
    <form onSubmit={apply} className="flex flex-wrap items-end gap-3 rounded-xl border bg-white p-4">
      <label className="text-sm">Start date<input className={input} type="date" required value={filters.start} onChange={e => setFilters({ ...filters, start: e.target.value })} disabled={saving} /></label>
      <label className="text-sm">End date<input className={input} type="date" required min={filters.start} value={filters.end} onChange={e => setFilters({ ...filters, end: e.target.value })} disabled={saving} /></label>
      <label className="text-sm">Facility<select className={input} value={filters.facilityId} onChange={e => setFilters({ ...filters, facilityId: e.target.value })} disabled={saving}>
        <option value="">All assigned facilities</option>{data?.facilities.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
      <label className="text-sm">Status<select className={input} value={filters.status} onChange={e => setFilters({ ...filters, status: e.target.value })} disabled={saving}>
        <option value="">All statuses</option>{statuses.map(status => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></label>
      <label className="text-sm">Worker<input className={input} type="search" maxLength={200} value={filters.search} onChange={e => setFilters({ ...filters, search: e.target.value })} placeholder="Search by name" disabled={saving} /></label>
      <button className={button} type="submit" disabled={saving}>Apply filters</button>
    </form>
    {loading ? <p role="status">Loading Time records…</p> : data && <>
      {!data.facilities.length && <p className="rounded-lg border bg-white p-4 text-sm">No facilities assigned. Contact your administrator for access.</p>}
      <section aria-label="Time summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">{summaries.map(([label, value]) => <div key={label} className="rounded-xl border bg-white p-4"><h2 className="text-sm text-slate-600">{label}</h2><p className="mt-2 text-2xl font-semibold text-[#012352]">{value}</p></div>)}</section>
      {!clockView && <p className="text-sm text-slate-600">Hours and daily details include only your authorized facilities and selected dates. Approving or returning a weekly timesheet requires approval access to every facility on that sheet.</p>}
      <div className="overflow-x-auto rounded-xl border bg-white"><table className="w-full text-left text-sm"><thead className="bg-slate-100"><tr>
        {(clockView ? ["Worker", "Facility", "Date", "Clock in", "Clock out", "Unpaid break", "Worked", "Status"] : ["Worker", "Facility", "Week", "Regular", "Overtime", "Unpaid break", "Status", "Action"]).map(label => <th scope="col" key={label} className="whitespace-nowrap p-3">{label}</th>)}
      </tr></thead><tbody>{clockView ? (data.records as ClientClockRow[]).map(row => <tr className="border-t" key={row.id}>
        <td className="p-3 font-medium">{row.worker_name}</td><td className="p-3">{row.facility_name}</td><td className="p-3">{row.work_date}</td><td className="p-3">{clock(row.clock_in_at)}</td><td className="p-3">{clock(row.clock_out_at)}</td><td className="p-3">{hours(row.break_seconds / 60)}{row.break_started_at ? " (in progress)" : ""}</td><td className="p-3">{hours(row.worked_seconds / 60)}</td><td className="p-3">{statusLabel(row.status)}</td>
      </tr>) : (data.records as ClientTimesheetRow[]).map(row => <tr className="border-t" key={rowKey(row)}>
        <td className="p-3 font-medium">{row.worker_name}</td><td className="p-3">{row.facility_name}</td><td className="whitespace-nowrap p-3">{row.period_start} – {row.period_end}</td><td className="p-3">{hours(row.regular_minutes)}</td><td className="p-3">{hours(row.overtime_minutes)}</td><td className="p-3">{hours(row.break_minutes)}</td><td className="p-3">{statusLabel(row.status)}{row.locked_at ? " · Locked" : ""}</td>
        <td className="p-3"><button className={button} onClick={() => { setSelectedKey(rowKey(row)); setNotes(""); }}>View timesheet<span className="sr-only"> for {row.worker_name} at {row.facility_name}</span></button></td>
      </tr>)}{!data.records.length && <tr><td colSpan={8} className="p-8 text-center text-slate-600">No Time records match your filters.</td></tr>}</tbody></table></div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm"><p>{data.total} records · Page {data.page} of {Math.max(1, Math.ceil(data.total / data.limit))}</p><div className="flex gap-2">
        <button className={button} disabled={saving || query.page <= 1} onClick={() => { setSelectedKey(""); setQuery({ ...query, page: query.page - 1 }); }}>Previous</button>
        <button className={button} disabled={saving || query.page * data.limit >= data.total} onClick={() => { setSelectedKey(""); setQuery({ ...query, page: query.page + 1 }); }}>Next</button></div></div>
    </>}
    {selected && !loading && <Dialog.Root open onOpenChange={open => { if (!open && !saving) setSelectedKey(""); }}><Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
      <Dialog.Content aria-label={`${selected.worker_name} timesheet`} onEscapeKeyDown={event => { if (saving) event.preventDefault(); }} onPointerDownOutside={event => { if (saving) event.preventDefault(); }} className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 space-y-4 overflow-y-auto rounded-xl bg-white p-6">
        <Dialog.Title className="text-xl font-semibold">{selected.worker_name} · {selected.facility_name}</Dialog.Title><p className="text-sm text-slate-600">{selected.period_start} – {selected.period_end} · {statusLabel(selected.status)}</p>
        <Dialog.Description className="text-sm text-slate-600">Full-week details for your authorized facilities. A decision applies to the weekly timesheet.</Dialog.Description>
        {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{["Date", "Facility", "Clock in", "Clock out", "Regular", "Overtime", "Unpaid break"].map(label => <th scope="col" className="p-2" key={label}>{label}</th>)}</tr></thead><tbody>{selected.review_entries.map(entry => <tr className="border-t" key={entry.id}>
          <td className="p-2">{entry.workDate}</td><td className="p-2">{entry.facilityName || selected.facility_name}</td><td className="p-2">{entry.clockIn || "—"}</td><td className="p-2">{entry.clockOut || "—"}</td><td className="p-2">{hours(entry.regularMinutes)}</td><td className="p-2">{hours(entry.overtimeMinutes)}</td><td className="p-2">{hours(entry.breakMinutes)}</td></tr>)}</tbody></table></div>
        {selected.can_review ? <label className="block text-sm">Review notes (required when returning for correction)<textarea className={input} maxLength={4000} value={notes} onChange={e => setNotes(e.target.value)} disabled={saving} /></label>
          : <p className="text-sm text-slate-600">{selected.locked_at ? "This timesheet is locked." : selected.status !== "submitted" ? "Only submitted timesheets can be reviewed." : !selected.full_review_scope ? "Approval access is required for every facility on this weekly timesheet. Contact your administrator if a review grant is needed." : "Another authorized reviewer is required."}</p>}
        <div className="flex flex-wrap justify-end gap-3"><button className={button} disabled={saving} onClick={() => setSelectedKey("")}>Close</button>
          {selected.can_review && <><button className={button} disabled={saving || !notes.trim()} onClick={() => void review(selected, "reject")}>Return for correction</button><button className={`${button} !bg-[var(--brand-primary)] !text-white`} disabled={saving} onClick={() => void review(selected, "approve")}>{saving ? "Saving…" : "Approve timesheet"}</button></>}</div>
      </Dialog.Content>
    </Dialog.Portal></Dialog.Root>}
  </main>;
}
