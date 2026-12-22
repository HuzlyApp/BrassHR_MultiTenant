"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FacilityWorkspace, RosterPerson } from "@/lib/facilities/workspace-types";
import AssignFacilityManager from "./AssignFacilityManager";
import FacilityPersonProfile from "@/app/admin_recruiter/my-facilities/FacilityPersonProfile";
import { exportRowsAsCsv } from "@/lib/admin/export-list-download";

type Option = { id: string; kind: "applicant" | "worker"; first_name: string | null; last_name: string | null; job_role: string | null; status: string | null };
const name = (p: { first_name: string | null; last_name: string | null }) => [p.first_name, p.last_name].filter(Boolean).join(" ") || "Unnamed person";
const button = "rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm disabled:opacity-50";

export default function FacilityRoster({ facilityId, manager = false, clientOnly = false, canEdit = false, canDelete = false }: {
  facilityId?: string; manager?: boolean; clientOnly?: boolean; canEdit?: boolean; canDelete?: boolean;
}) {
  const [data, setData] = useState<FacilityWorkspace | null>(null);
  const [tab, setTab] = useState<"applicant" | "worker" | "managers" | "clients">("applicant");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [options, setOptions] = useState<Option[]>([]);
  const [selection, setSelection] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [selectedPerson, setSelectedPerson] = useState<RosterPerson | null>(null);
  const endpoint = manager ? `/api/admin/facility-portal${facilityId ? `?facilityId=${encodeURIComponent(facilityId)}` : ""}`
    : `/api/admin/facilities/${encodeURIComponent(facilityId ?? "")}/roster`;
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(endpoint, { cache: "no-store", signal });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Unable to load assignments");
      if (!signal?.aborted) { setData(payload); setOptions([]); setSelection(""); setError(""); return payload as FacilityWorkspace; }
    } catch (e) {
      if (!signal?.aborted) { setData(null); setOptions([]); setSelection(""); setError(e instanceof Error ? e.message : "Unable to load assignments"); }
    }
    return null;
  }, [endpoint]);
  useEffect(() => {
    setData(null); setOptions([]); setSelection(""); setQuery(""); setStatus("");
    const controller = new AbortController();
    void load(controller.signal);
    // Recheck revocation on focus and while the portal remains open.
    const refresh = () => { if (document.visibilityState !== "hidden") void load(controller.signal); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    const interval = window.setInterval(refresh, 30000);
    return () => { controller.abort(); window.clearInterval(interval); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [load]);
  const facility = data?.facilities.find(f => f.id === facilityId);
  const editable = !clientOnly && facilityId && (manager ? facility?.can_manage_assignments : canEdit);
  const deletable = !clientOnly && facilityId && (manager ? facility?.can_manage_assignments : canDelete);
  const people = useMemo(() => (data?.people ?? []).filter(p => p.kind === tab && (!status || p.status === status)
    && [name(p), p.job_role, p.location].join(" ").toLowerCase().includes(query.toLowerCase())), [data, tab, status, query]);

  async function mutate(method: "POST" | "DELETE", body: object) {
    setBusy(true); setError("");
    try {
      const response = await fetch(endpoint, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not update assignment");
      setData(payload); setOptions([]); setSelection("");
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not update assignment";
      if (await load()) setError(message);
    }
    finally { setBusy(false); }
  }
  async function loadOptions() {
    setBusy(true);
    try {
      const response = await fetch(`${endpoint}${endpoint.includes("?") ? "&" : "?"}options=1`, { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Unable to load people");
      setOptions(payload.people);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to load people"); }
    finally { setBusy(false); }
  }
  async function exportPeople() {
    // Reauthorize before exporting so a revoked grant cannot export stale browser data.
    const fresh = await load();
    if (!fresh) return;
    const visible = fresh.people.filter(p => p.kind === tab && (!status || p.status === status)
      && [name(p),p.job_role,p.location].join(" ").toLowerCase().includes(query.toLowerCase()));
    const safe = (v: string | null) => (v ?? "").replace(/^[=+@\-\t\r]/, "'$&");
    exportRowsAsCsv(visible, [
      { header: "Name", value: p => safe(name(p)) }, { header: "Role", value: p => safe(p.job_role) },
      { header: "Status", value: p => safe(p.status) }, { header: "Location", value: p => safe(p.location) },
      { header: "Assigned date", value: p => p.assigned_at },
    ], "facility-assignments.csv");
  }
  if (!data) return <p role={error ? "alert" : "status"} className="p-4 text-sm">{error || "Loading facility assignments…"}</p>;
  if (manager && selectedPerson && data.people.some(p => p.id === selectedPerson.id)) {
    return <FacilityPersonProfile key={selectedPerson.id} person={selectedPerson} onClose={() => setSelectedPerson(null)} />;
  }
  return <section className="space-y-4 rounded-xl border border-[#E5E7EB] bg-white p-3 sm:p-4 lg:p-5">
    <h2 className="text-lg font-semibold">Assigned People</h2>
    <p className="text-sm text-slate-600">{facilityId ? 1 : data.facilities.length} {manager ? "authorized" : "active"} facilities · {data.people.filter(p => p.kind === "applicant").length} applicants · {data.people.filter(p => p.kind === "worker").length} workers</p>
    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Facility records">
      {(["applicant", "worker", ...(clientOnly ? ["managers"] : !manager ? ["managers", "clients"] : [])] as const).map(value => <button key={value} type="button" role="tab" aria-selected={tab === value}
        className={`${button} ${tab === value ? "bg-slate-100 font-semibold" : ""}`} onClick={() => { setTab(value as typeof tab); setStatus(""); setSelection(""); }}>
        {value === "applicant" ? "Applicants" : value === "worker" ? "Workers" : value === "managers" ? "Facility Managers" : "Clients"}</button>)}
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {tab === "managers" || tab === "clients" ? <div className="space-y-3">
      {!clientOnly && facility && <AssignFacilityManager key={`${facility.id}-${tab}`} facility={facility} portalRole={tab === "clients" ? "client_portal" : "facility_manager"} assignedUserIds={(tab === "clients" ? data.clientUsers ?? [] : data.managers).map(m => m.user_id)} onAssigned={() => load()} />}
      {!clientOnly && <p className="text-sm text-slate-600">Manage each manager’s full client and facility access in User Management.</p>}
      {(tab === "clients" ? data.clientUsers ?? [] : data.managers).length === 0 && <p>{tab === "clients" ? "No Clients assigned." : "No Facility Managers assigned."}</p>}
      {(tab === "clients" ? data.clientUsers ?? [] : data.managers).map(m => <p key={`${m.user_id}-${m.facility_id || ""}`} className="text-sm">{name(m)}{m.facility_id ? ` · ${data.facilities.find(f => f.id === m.facility_id)?.name || "Facility"}` : ""} · {m.can_manage_assignments ? "Can manage assignments" : "Read only"} · Assigned {new Date(m.assigned_at).toLocaleDateString()}</p>)}
    </div> : <>
      <div className="flex flex-wrap gap-2">
        <input aria-label="Search assigned people" placeholder="Search name, role, or location" className="min-w-48 flex-1 rounded-lg border px-3 py-2 text-sm" value={query} onChange={e => setQuery(e.target.value)} />
        <select aria-label="Filter assignment status" className={button} value={status} onChange={e => setStatus(e.target.value)}><option value="">All statuses</option>
          {[...new Set(data.people.filter(p => p.kind === tab).map(p => p.status).filter(Boolean))].map(s => <option key={s} value={s!}>{s}</option>)}</select>
        <button type="button" className={button} onClick={async () => { await load(); }} disabled={busy}>Refresh</button>
        <button type="button" className={button} onClick={exportPeople}>Export visible records</button>
      </div>
      {editable && <div className="flex flex-wrap gap-2">
        <button type="button" className={`${button} bg-[var(--brand-primary)] text-white`} disabled={busy} onClick={loadOptions}>Assign {tab === "applicant" ? "applicant" : "worker"}</button>
        {options.length > 0 && <select aria-label="Choose person to assign" className={`${button} max-w-full`} value={selection} onChange={e => setSelection(e.target.value)}>
          <option value="">Select a person</option>{options.filter(o => o.kind === tab && (!status || o.status === status) && !data.people.some(p => p.kind === o.kind && p.person_id === o.id)).filter(o => [name(o),o.job_role].join(" ").toLowerCase().includes(query.toLowerCase())).map(o => <option key={o.id} value={o.id}>{name(o)} · {o.job_role || "No role"}</option>)}</select>}
        <button type="button" className={button} disabled={!selection || busy} onClick={() => void mutate("POST", { kind: tab, personId: selection })}>Confirm assignment</button>
      </div>}
      <div className="overflow-x-auto"><table className="w-full min-w-[760px] border-collapse text-left text-sm"><thead className="bg-[#F3F4F6]"><tr className="border-b border-[#E5E7EB]">{["Name", "Role", "Status", "Location", "Assignment", "Assigned date", ...(deletable ? ["Action"] : [])].map(h => <th className="border-r border-[#E5E7EB] px-4 py-3 text-sm font-medium uppercase tracking-[0.08em] text-black" key={h}>{h}</th>)}</tr></thead>
        <tbody>{people.map((p: RosterPerson) => <tr key={p.id} className="border-b"><td className="p-2">{manager ? <button type="button" className="text-[var(--brand-primary)] underline" onClick={() => setSelectedPerson(p)}>{name(p)}</button> : name(p)}</td><td className="p-2">{p.job_role || "—"}</td><td className="p-2">{p.status || "—"}</td><td className="p-2">{p.location || "—"}</td><td className="p-2">{p.assignment_status}</td><td className="p-2">{new Date(p.assigned_at).toLocaleDateString()}</td>
          {deletable && <td className="p-2"><button type="button" className={button} disabled={busy} onClick={() => { if (window.confirm(`Unassign ${name(p)}?`)) void mutate("DELETE", { assignmentId: p.id }); }}>Unassign</button></td>}</tr>)}</tbody></table></div>
      {people.length === 0 && <p className="text-sm text-slate-500">No assigned records match your filters.</p>}
      <details><summary className="cursor-pointer text-sm font-medium">Recent facility activity</summary><ul className="mt-2 space-y-2 text-sm">{data.activity.map(a => <li key={a.id}>{a.action} · {new Date(a.occurred_at).toLocaleString()}</li>)}</ul></details>
    </>}
  </section>;
}
