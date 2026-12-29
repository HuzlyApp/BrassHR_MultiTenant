"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import type { ClientPortalData } from "@/lib/facilities/client-portal-data";
import type { RosterPerson, WorkspaceFacility } from "@/lib/facilities/workspace-types";
import { STAFF_REQUEST_STATUSES, staffRequestInput, staffRequestStatusLabel, type ClientStaffingRequest, type StaffRequestInput } from "@/lib/facilities/staff-request-contract";
import FacilityPersonProfile from "@/app/admin_recruiter/my-facilities/FacilityPersonProfile";

const button = "rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-[#012352] disabled:cursor-not-allowed disabled:opacity-50";
const primary = button + " !border-transparent !bg-[var(--brand-primary)] !text-white";
const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900";
const name = (p: RosterPerson) => [p.first_name, p.last_name].filter(Boolean).join(" ") || "Unnamed person";
const active = (r: ClientStaffingRequest) => r.status === "submitted" || r.status === "in_progress";
const endpoint = "/api/admin/facility-portal/staff-requests";

function RequestForm({ request, facilities, busy, onSave, onClose }: {
  request: ClientStaffingRequest | null; facilities: WorkspaceFacility[]; busy: boolean;
  onSave: (input: StaffRequestInput) => void; onClose: () => void;
}) {
  const [validation, setValidation] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const parsed = staffRequestInput.safeParse({
      facilityId: fields.get("facilityId"), position: fields.get("position"),
      workersCount: Number(fields.get("workersCount")), startDate: fields.get("startDate"),
      endDate: fields.get("endDate") || null, notes: fields.get("notes") || "",
    });
    if (!parsed.success) { setValidation(parsed.error.issues[0].message); return; }
    setValidation(""); onSave(parsed.data);
  }
  return <section aria-label={request ? "Edit staff request" : "New staff request"} className="rounded-xl border bg-white p-5">
    <h2 className="mb-4 text-lg font-semibold">{request ? "Edit request" : "New request"}</h2>
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <label className="text-sm">Position<input className={input} name="position" required maxLength={200} defaultValue={request?.position} /></label>
      <label className="text-sm">Number of workers<input className={input} name="workersCount" type="number" required min={1} max={999} step={1} defaultValue={request?.workers_count ?? 1} /></label>
      <label className="text-sm sm:col-span-2">Facility / location<select className={input} name="facilityId" required defaultValue={request?.facility_id ?? (facilities.length === 1 ? facilities[0].id : "")}>
        <option value="" disabled>Select a facility</option>{facilities.map(f => <option key={f.id} value={f.id}>{f.name}{f.address ? " · " + f.address : ""}</option>)}
      </select></label>
      <label className="text-sm">Start date<input className={input} name="startDate" type="date" required defaultValue={request?.start_date ?? ""} /></label>
      <label className="text-sm">End date (optional)<input className={input} name="endDate" type="date" defaultValue={request?.end_date ?? ""} /></label>
      <label className="text-sm sm:col-span-2">Notes (optional)<textarea className={input} name="notes" rows={3} maxLength={5000} defaultValue={request?.notes ?? ""} /></label>
      {validation && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{validation}</p>}
      <div className="flex gap-3 sm:col-span-2">
        <button type="submit" className={primary} disabled={busy}>{busy ? "Saving…" : request ? "Save changes" : "Submit request"}</button>
        <button type="button" className={button} disabled={busy} onClick={onClose}>Discard changes</button>
      </div>
    </form>
  </section>;
}

export default function ClientStaffingView({ view, initialData, initialError = "" }: {
  view: "staff-requests" | "people"; initialData?: ClientPortalData | null; initialError?: string;
}) {
  const params = useSearchParams();
  const [peopleView, setPeopleView] = useState(params?.get("view") === "existing-staff" ? "existing-staff" : "candidates");
  const [data, setData] = useState<ClientPortalData | null>(initialData ?? null);
  const [error, setError] = useState(initialError);
  const [message, setMessage] = useState("");
  const [facilityId, setFacilityId] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [relationId, setRelationId] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [form, setForm] = useState<{ request: ClientStaffingRequest | null } | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [person, setPerson] = useState<RosterPerson | null>(null);
  const generation = useRef(0);
  const mutation = useRef(false);
  const load = useCallback(async () => {
    const current = ++generation.current;
    try {
      const response = await fetch("/api/admin/facility-portal?view=" + view, { cache: "no-store", signal: AbortSignal.timeout(15000) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not load your records.");
      if (current !== generation.current) return;
      setData(payload); setError("");
      setPerson(previous => previous && payload.people.some((p: RosterPerson) => p.id === previous.id) ? previous : null);
      setFacilityId(previous => payload.facilities.some((f: WorkspaceFacility) => f.id === previous) ? previous : "");
      setForm(previous => previous && (!previous.request || payload.staffingRequests?.some((r: ClientStaffingRequest) => r.id === previous.request!.id && active(r))) ? previous : null);
    } catch (failure) {
      if (current !== generation.current) return;
      setData(null); setPerson(null); setForm(null); setCancelling(false);
      setError(failure instanceof Error && failure.name !== "TimeoutError" ? failure.message : "Loading took too long. Try again.");
    }
  }, [view]);
  useEffect(() => {
    if (initialData === undefined) void load();
    const refresh = () => { if (!mutation.current && document.visibilityState !== "hidden") void load(); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    const interval = window.setInterval(refresh, 30000);
    const invalidate = () => { ++generation.current; };
    return () => { invalidate(); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); window.clearInterval(interval); };
  }, [load, initialData]);
  const facilities = data?.facilities ?? [];
  const requests = data?.staffingRequests ?? [];
  const facilityName = (id: string) => facilities.find(f => f.id === id)?.name ?? "Assigned facility";
  const selected = requests.find(r => r.id === selectedId && (!facilityId || r.facility_id === facilityId));
  const people = (data?.people ?? []).filter(p => p.kind === (peopleView === "candidates" ? "applicant" : "worker"));
  const relations = [...new Map(people.filter(p => p.request_id || p.job_id).map(p => [p.request_id || p.job_id, p.request_title || p.job_role || "Staff request"])).entries()];
  const visiblePeople = people.filter(p => (!facilityId || p.facility_id === facilityId)
    && (!relationId || (p.request_id || p.job_id) === relationId)
    && [name(p), p.job_role, p.request_title, p.status].join(" ").toLowerCase().includes(search.toLowerCase()));
  const visibleRequests = requests.filter(r => (!facilityId || r.facility_id === facilityId)
    && (!status || r.status === status) && [r.position, facilityName(r.facility_id)].join(" ").toLowerCase().includes(search.toLowerCase()));

  async function mutate(url: string, method: string, body: unknown, success: string) {
    if (mutation.current) return;
    mutation.current = true; ++generation.current;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not save request.");
      setSelectedId(payload.request.id); setForm(null); setCancelling(false); setMessage(success);
      await load();
    } catch (failure) {
      setError(failure instanceof Error && failure.name !== "TimeoutError" ? failure.message : "Saving took too long. Reload to check whether it completed.");
      // A stale or revoked selection must be reauthorized before showing details again.
      setData(null); setPerson(null); setForm(null); setCancelling(false);
    } finally { mutation.current = false; setBusy(false); }
  }

  return <main className="space-y-5 bg-slate-50 p-4 text-slate-900 sm:p-8">
    <div className="flex flex-wrap items-center justify-between gap-3"><div>
      <h1 className="text-2xl font-semibold text-[#012352]">{view === "staff-requests" ? "Staff Requests" : "People"}</h1>
      <p className="mt-2 text-sm text-slate-600">{view === "staff-requests" ? "Request workers and track your staffing needs." : "Candidates and existing staff for your assigned facilities."}</p>
    </div>{view === "staff-requests" && data?.staffingPermissions?.canEdit && <button className={primary} disabled={!facilities.length || busy} onClick={() => { setForm({ request: null }); setSelectedId(""); setError(""); }}>New request</button>}</div>
    {message && <p role="status" className="text-sm text-green-800">{message}</p>}
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error} <button className={button} onClick={() => void load()} disabled={busy}>Reload records</button></div>}
    {data && <p className="text-sm text-slate-600">{data.client?.name || "Client Portal"} · Your assigned facilities</p>}
    {!data ? !error && <p role="status">Loading records…</p> : <>
      {!facilities.length && <p className="rounded-lg border bg-white p-4 text-sm">No facilities assigned. Contact your administrator for access.</p>}
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-48 text-sm">Facility<select className={input} value={facilityId} onChange={e => { setFacilityId(e.target.value); setPerson(null); setCancelling(false); setForm(null); }}>
          <option value="">All assigned facilities</option>{facilities.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
        <label className="min-w-48 text-sm">Search<input className={input} type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder={view === "people" ? "Name or position" : "Position or facility"} /></label>
        {view === "staff-requests" && <label className="text-sm">Status<select className={input} value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">All statuses</option>{STAFF_REQUEST_STATUSES.map(s => <option key={s} value={s}>{staffRequestStatusLabel(s)}</option>)}</select></label>}
      </div>
      {view === "staff-requests" ? <>
        {form && <RequestForm key={form.request?.id ?? "new"} request={form.request} facilities={form.request?.job_requisition_id ? facilities.filter(f => f.id === form.request?.facility_id) : facilities} busy={busy} onClose={() => setForm(null)}
          onSave={input => void mutate(form.request ? endpoint + "/" + form.request.id : endpoint, form.request ? "PATCH" : "POST",
            form.request ? { request: input, version: form.request.version } : input, form.request ? "Request updated." : "Request submitted.")} />}
        <div className="overflow-x-auto rounded-xl border bg-white"><table className="w-full text-left text-sm">
          <thead className="bg-slate-100"><tr>{["Position", "Workers", "Facility", "Dates", "Status", "Action"].map(h => <th scope="col" key={h} className="p-3">{h}</th>)}</tr></thead>
          <tbody>{visibleRequests.map(r => <tr key={r.id} className="border-t">
            <td className="p-3 font-medium">{r.position}</td><td className="p-3">{r.workers_count}</td><td className="p-3">{facilityName(r.facility_id)}</td>
            <td className="p-3">{r.start_date || "Start date not set"}{r.end_date ? " – " + r.end_date : ""}</td><td className="p-3">{staffRequestStatusLabel(r.status)}</td>
            <td className="p-3"><button className={button} onClick={() => { setSelectedId(r.id); setCancelling(false); setForm(null); }}>View request<span className="sr-only"> for {r.position}</span></button></td>
          </tr>)}{!visibleRequests.length && <tr><td className="p-8 text-center text-slate-600" colSpan={6}>No staff requests match your filters.</td></tr>}</tbody></table></div>
        {selected && !form && <section aria-label="Staff request detail" className="space-y-4 rounded-xl border bg-white p-5">
          <h2 className="text-lg font-semibold">{selected.position}</h2>
          <p className="text-sm">{selected.workers_count} workers · {facilityName(selected.facility_id)} · {staffRequestStatusLabel(selected.status)}</p>
          <p className="text-sm">{selected.start_date || "Start date not set"}{selected.end_date ? " – " + selected.end_date : ""}</p>
          <p className="whitespace-pre-wrap break-words text-sm">{selected.notes || "No additional notes."}</p>
          <div className="flex flex-wrap gap-3">{active(selected) && <>
            {data?.staffingPermissions?.canEdit && <button className={button} disabled={busy} onClick={() => setForm({ request: selected })}>Edit request</button>}
            {data?.staffingPermissions?.canDelete && <button className={button} disabled={busy} onClick={() => setCancelling(true)}>Cancel request</button>}
          </>}<button className={button} disabled={busy} onClick={() => { setSelectedId(""); setCancelling(false); }}>Close details</button></div>
          {cancelling && <div role="dialog" aria-label="Cancel staff request" className="space-y-3 rounded-lg border p-4">
            <p>Cancel this staff request? Your staffing team will see it as cancelled.</p>
            <div className="flex gap-3"><button className={primary} disabled={busy} onClick={() => void mutate(endpoint + "/" + selected.id + "/cancel", "POST", { version: selected.version }, "Request cancelled.")}>Confirm cancellation</button>
              <button className={button} disabled={busy} onClick={() => setCancelling(false)}>Keep request</button></div>
          </div>}
        </section>}
      </> : <>
        <div role="tablist" aria-label="People views" className="flex gap-3">{[["candidates", "Candidates"], ["existing-staff", "Existing Staff"]].map(([key, label]) =>
          <button key={key} id={"people-tab-" + key} role="tab" aria-controls="people-panel" aria-selected={peopleView === key} className={peopleView === key ? primary : button}
            onClick={() => { setPeopleView(key); setPerson(null); setRelationId(""); }}>{label}</button>)}</div>
        {peopleView === "candidates" && <label className="block max-w-sm text-sm">Request / job<select className={input} value={relationId} onChange={e => setRelationId(e.target.value)}>
          <option value="">All requests and jobs</option>{relations.map(([id, label]) => <option key={id} value={id ?? ""}>{label}</option>)}</select></label>}
        <div id="people-panel" role="tabpanel" aria-labelledby={"people-tab-" + peopleView} className="overflow-x-auto rounded-xl border bg-white">
          <table className="w-full text-left text-sm"><thead className="bg-slate-100"><tr>{["Name", "Position", "Facility", "Request / job", "Status", "Action"].map(h => <th scope="col" key={h} className="p-3">{h}</th>)}</tr></thead>
            <tbody>{visiblePeople.map(p => <tr key={p.id} className="border-t"><td className="p-3 font-medium">{name(p)}</td><td className="p-3">{p.job_role || "—"}</td>
              <td className="p-3">{facilityName(p.facility_id)}</td><td className="p-3">{p.request_title || "Facility assignment"}</td>
              <td className="p-3">{p.assignment_status === "assigned" ? p.status || "Assigned" : p.assignment_status === "matched" ? "Matched" : "Submitted"}</td>
              <td className="p-3"><button className={button} onClick={() => setPerson(p)}>View profile<span className="sr-only"> for {name(p)}</span></button></td></tr>)}
              {!visiblePeople.length && <tr><td className="p-8 text-center text-slate-600" colSpan={6}>No {peopleView === "candidates" ? "candidates" : "existing staff"} match your filters.</td></tr>}
            </tbody></table>
        </div>
        {person && visiblePeople.some(p => p.id === person.id) && <FacilityPersonProfile key={person.id} person={person} onClose={() => setPerson(null)} />}
      </>}
    </>}
  </main>;
}
