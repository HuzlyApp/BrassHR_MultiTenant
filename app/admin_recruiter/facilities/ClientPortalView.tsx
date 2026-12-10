"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { CLIENT_PORTAL_VIEWS, type ClientPortalView as View } from "@/lib/facilities/client-portal-nav";
import type { ClientPortalData } from "@/lib/facilities/client-portal-data";
import FacilityPersonProfile from "@/app/admin_recruiter/my-facilities/FacilityPersonProfile";
import type { RosterPerson } from "@/lib/facilities/workspace-types";

const personName = (p: { first_name: string | null; last_name: string | null }) => [p.first_name, p.last_name].filter(Boolean).join(" ") || "Unnamed person";
const date = (value: string) => value.slice(0, 10);
const hours = (minutes: number) => `${(minutes / 60).toFixed(2)} h`;

function DataTable({ headers, rows, empty }: { headers: string[]; rows: { id: string; cells: ReactNode[] }[]; empty: string }) {
  if (!rows.length) return <p className="rounded-xl border border-dashed border-[#CBD5E1] bg-white p-8 text-center text-sm text-[#64748B]">{empty}</p>;
  return <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white"><table className="w-full text-left text-sm"><thead className="bg-[#F1F5F9] text-[#475569]"><tr>{headers.map(h => <th key={h} scope="col" className="whitespace-nowrap px-4 py-3 font-medium">{h}</th>)}</tr></thead><tbody className="divide-y divide-[#E2E8F0]">{rows.map(row => <tr key={row.id}>{row.cells.map((cell, i) => <td key={i} className="px-4 py-3">{cell}</td>)}</tr>)}</tbody></table></div>;
}

export default function ClientPortalView({ view }: { view: View }) {
  const [data, setData] = useState<ClientPortalData | null>(null);
  const [error, setError] = useState("");
  const [facilityId, setFacilityId] = useState("");
  const [search, setSearch] = useState("");
  const [person, setPerson] = useState<RosterPerson | null>(null);
  const title = CLIENT_PORTAL_VIEWS.find(v => v.key === view)!.label;
  useEffect(() => {
    const controller = new AbortController();
    let latest = 0;
    async function load() {
      const request = ++latest;
      try {
        const response = await fetch(`/api/admin/facility-portal?view=${view}`, { cache: "no-store", signal: controller.signal });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || `Unable to load ${title.toLowerCase()}`);
        if (!controller.signal.aborted && request === latest) {
          setData(payload); setError("");
          setPerson(current => current && payload.people.some((p: RosterPerson) => p.id === current.id) ? current : null);
          setFacilityId(current => payload.facilities.some((f: { id: string }) => f.id === current) ? current : "");
        }
      } catch (e) {
        if (!controller.signal.aborted && request === latest) { setData(null); setPerson(null); setError(e instanceof Error ? e.message : "Unable to load portal"); }
      }
    }
    void load();
    const refresh = () => void load();
    window.addEventListener("focus", refresh);
    const interval = window.setInterval(refresh, 30000);
    return () => { controller.abort(); window.clearInterval(interval); window.removeEventListener("focus", refresh); };
  }, [view, title]);
  const facilities = data?.facilities ?? [];
  const facilityName = (id: string) => facilities.find(f => f.id === id)?.name || "Assigned facility";
  const matches = (id: string) => !facilityId || facilityId === id;
  const people = (data?.people ?? []).filter(p => matches(p.facility_id) && [personName(p), p.job_role, p.status, facilityName(p.facility_id)].join(" ").toLowerCase().includes(search.toLowerCase()));
  let content: ReactNode;
  if (data) {
    switch (view) {
      case "candidates":
      case "assignments": {
        const rows = people.filter(p => p.kind === (view === "candidates" ? "applicant" : "worker"));
        content = <DataTable headers={[view === "candidates" ? "Candidate" : "Worker", "Facility", "Role", "Status", "Assigned"]} rows={rows.map(p => ({ id: p.id, cells: [<button key={p.id} type="button" onClick={() => setPerson(p)} className="font-medium text-[var(--brand-primary)] underline-offset-2 hover:underline">{personName(p)}</button>, facilityName(p.facility_id), p.job_role || "—", p.status || p.assignment_status, date(p.assigned_at)] }))} empty={`No ${view === "candidates" ? "candidates" : "worker assignments"} match your assigned facilities and filters.`} />;
        break;
      }
      case "timesheets":
        content = <><p className="text-sm text-[#64748B]">Latest 200 daily entries for workers assigned to your facilities. Hours shown belong to these facilities.</p><DataTable headers={["Worker", "Facility", "Work date", "Regular", "Overtime", "Breaks"]} rows={(data.timesheetEntries ?? []).filter(e => matches(e.facility_id)).map(e => ({ id: e.id, cells: [personName(data.people.find(p => p.kind === "worker" && p.person_id === e.worker_id)!), facilityName(e.facility_id), e.work_date, hours(e.regular_minutes), hours(e.overtime_minutes), hours(e.break_minutes)] }))} empty="No timesheet entries for workers in your assigned facilities." /></>;
        break;
      case "reports":
        content = <DataTable headers={["Facility", "Candidates", "Workers", "Facility managers"]} rows={facilities.filter(f => matches(f.id)).map(f => ({ id: f.id, cells: [f.name, new Set(data.people.filter(p => p.facility_id === f.id && p.kind === "applicant").map(p => p.person_id)).size, new Set(data.people.filter(p => p.facility_id === f.id && p.kind === "worker").map(p => p.person_id)).size, new Set(data.managers.filter(m => m.facility_id === f.id).map(m => m.user_id)).size] }))} empty="No assigned facilities to report on." />;
        break;
      case "users-roles":
        content = <><p className="text-sm text-[#64748B]">Your account and facility manager contacts. Contact your administrator to change access.</p><DataTable headers={["User", "Role", "Facility", "Access"]} rows={[
          ...(data.portalUser ? [{ id: data.portalUser.id, cells: [personName(data.portalUser), "Client", "Your assigned facilities", "View only"] }] : []),
          ...data.managers.filter(m => !m.facility_id || matches(m.facility_id)).map(m => ({ id: `${m.user_id}:${m.facility_id}`, cells: [personName(m), "Facility Manager", m.facility_id ? facilityName(m.facility_id) : "Assigned facilities", "Facility contact"] })),
        ]} empty="No users assigned to these facilities." /></>;
        break;
      case "audit-log":
        content = <><p className="text-sm text-[#64748B]">Latest 200 access and assignment events for your assigned facilities.</p><DataTable headers={["Date", "Facility", "Event"]} rows={data.activity.filter(e => matches(e.facility_id)).map(e => ({ id: e.id, cells: [new Date(e.occurred_at).toLocaleString(), facilityName(e.facility_id), e.action] }))} empty="No audit events for your assigned facilities." /></>;
        break;
      case "staff-requests":
        content = <p className="rounded-xl border border-[#E2E8F0] bg-white p-6 text-sm text-[#64748B]">Staffing requests are not available in the client portal yet. Contact your staffing team for requests at your assigned facilities.</p>;
        break;
      case "invoices":
        content = <p className="rounded-xl border border-[#E2E8F0] bg-white p-6 text-sm text-[#64748B]">Invoices are not available in the client portal yet. Contact your staffing team for billing for your assigned facilities.</p>;
    }
  }
  return <div className="min-w-0 space-y-5 bg-[#F8FAFC] px-4 py-5 sm:px-6 lg:px-8">
    <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-semibold tracking-tight text-[#012352]">{title}</h1><span className="rounded-md bg-blue-50 px-3 py-1 text-xs font-medium text-[#012352]">Client Portal · View only</span></div>
    {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</p> : !data ? <p role="status">Loading {title.toLowerCase()}…</p> : <>
      <p className="text-sm text-[#64748B]">{data.client?.name || "Client Portal"} · Your assigned facilities</p>
      <div className="flex flex-wrap gap-3"><label className="text-sm text-[#475569]">Facility<select aria-label="Filter by facility" value={facilityId} onChange={e => { setFacilityId(e.target.value); setPerson(null); }} className="ml-2 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2"><option value="">All assigned facilities</option>{facilities.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
        {(view === "candidates" || view === "assignments") && <input type="search" aria-label="Search people" placeholder="Search name, role, or status" value={search} onChange={e => setSearch(e.target.value)} className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm" />}
      </div>{content}
      {person && <FacilityPersonProfile key={`${person.facility_id}:${person.person_id}`} person={person} onClose={() => setPerson(null)} />}
    </>}
  </div>;
}
