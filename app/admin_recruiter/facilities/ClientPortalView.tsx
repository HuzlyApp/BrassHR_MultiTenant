"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Download, LockKeyhole, RefreshCw, Users, Building2, Clock3, ShieldCheck } from "lucide-react";
import { CLIENT_PORTAL_VIEWS, type ClientPortalView as View } from "@/lib/facilities/client-portal-nav";
import type { ClientPortalData } from "@/lib/facilities/client-portal-data";
import { exportRowsAsCsv } from "@/lib/admin/export-list-download";
import FacilityPersonProfile from "@/app/admin_recruiter/my-facilities/FacilityPersonProfile";
import type { RosterPerson } from "@/lib/facilities/workspace-types";

const button = "inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[#012352] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";
const input = "min-h-9 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]";
const personName = (p?: { first_name: string | null; last_name: string | null }) => p ? [p.first_name, p.last_name].filter(Boolean).join(" ") || "Unnamed person" : "Assigned worker";
const date = (value?: string | null) => value ? value.slice(0, 10) : "—";
const hours = (minutes: number) => `${(minutes / 60).toFixed(2)} h`;
const unique = (values: string[]) => new Set(values).size;
const subtitles: Record<View, string> = {
  "staff-requests": "Requests for temporary staff and their approval status.",
  candidates: "Candidates assigned to your facilities, with their roles and current status.",
  timesheets: "Review worked time for workers in your assigned facilities.",
  assignments: "Workers and their current assignments across your facilities.",
  invoices: "Client invoices, service periods, and billing status.",
  reports: "Workforce and hours reports for your assigned facilities.",
  "users-roles": "Your client account, facility contacts, and access scope.",
  "audit-log": "Access and assignment activity for your facilities, newest first.",
};
const reportTabs = [
  ["workforce", "Workforce overview"], ["spend", "Spend vs budget"], ["hours", "Regular vs overtime hours"],
  ["requests", "Requests by status"], ["trend", "Monthly spend"],
] as const;

function Badge({ children }: { children: ReactNode }) {
  return <span className="inline-flex rounded-md bg-blue-50 px-2 py-1 text-xs font-medium text-[#1D4ED8]">{children}</span>;
}
function Summary({ items }: { items: { label: string; value: ReactNode; detail: string; icon?: typeof Users }[] }) {
  return <section aria-label="Page summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{items.map(({ label, value, detail, icon: Icon }) => <div key={label} className="rounded-xl border border-[#E2E8F0] bg-white p-5"><div className="flex items-center justify-between gap-2"><h2 className="text-sm font-medium text-[#64748B]">{label}</h2>{Icon && <Icon className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden />}</div><p className="mt-2 text-2xl font-semibold text-[#012352]">{value}</p><p className="mt-1 text-xs leading-5 text-[#64748B]">{detail}</p></div>)}</section>;
}
function Tabs({ label, items, value, onChange }: { label: string; items: readonly (readonly [string, string])[]; value: string; onChange: (value: string) => void }) {
  return <div role="group" aria-label={label} className="flex flex-wrap gap-2">{items.map(([key, name]) => <button type="button" key={key} aria-pressed={value === key} onClick={() => onChange(key)} className={`${button} ${value === key ? "!border-[var(--brand-primary)] !bg-blue-50 !text-[var(--brand-primary)]" : ""}`}>{name}</button>)}</div>;
}
function DataTable({ headers, rows, empty, loading = false }: { headers: string[]; rows: { id: string; cells: ReactNode[] }[]; empty: string; loading?: boolean }) {
  return <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white"><table className="w-full text-left text-sm"><thead className="bg-[#F8FAFC] text-xs uppercase tracking-wide text-[#64748B]"><tr>{headers.map(h => <th key={h} scope="col" className="whitespace-nowrap px-4 py-3 font-medium">{h}</th>)}</tr></thead><tbody className="divide-y divide-[#F1F5F9]">{rows.map(row => <tr key={row.id}>{row.cells.map((cell, i) => <td key={i} className="px-4 py-4">{cell}</td>)}</tr>)}{!rows.length && <tr><td colSpan={headers.length} className="px-6 py-12 text-center text-sm text-[#64748B]">{loading ? "Loading records…" : empty}</td></tr>}</tbody></table></div>;
}

export default function ClientPortalView({ view, initialData, initialError = "" }: { view: View; initialData?: ClientPortalData | null; initialError?: string }) {
  const [data, setData] = useState<ClientPortalData | null>(initialData ?? null);
  const [error, setError] = useState(initialError);
  const [retry, setRetry] = useState(0);
  const [facilityId, setFacilityId] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [report, setReport] = useState("workforce");
  const [person, setPerson] = useState<RosterPerson | null>(null);
  const [week, setWeek] = useState("");
  const title = CLIENT_PORTAL_VIEWS.find(v => v.key === view)!.label;
  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    async function load() {
      if (pending) return;
      pending = true;
      const request = new AbortController();
      const timeout = window.setTimeout(() => request.abort(), 15000);
      try {
        const response = await fetch(`/api/admin/facility-portal?view=${view}`, { cache: "no-store", signal: AbortSignal.any([controller.signal, request.signal]) });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || `Unable to load ${title.toLowerCase()}`);
        if (!controller.signal.aborted) {
          setData(payload); setError("");
          setPerson(current => current && payload.people.some((p: RosterPerson) => p.id === current.id) ? current : null);
          setFacilityId(current => payload.facilities.some((f: { id: string }) => f.id === current) ? current : "");
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          setData(null); setPerson(null);
          setError(request.signal.aborted ? "This page took too long to load. Please try again." : e instanceof Error ? e.message : "Unable to load portal");
        }
      } finally { window.clearTimeout(timeout); pending = false; }
    }
    if (initialData === undefined || retry > 0) void load();
    const refresh = () => void load();
    window.addEventListener("focus", refresh);
    const interval = window.setInterval(refresh, 30000);
    return () => { controller.abort(); window.clearInterval(interval); window.removeEventListener("focus", refresh); };
  }, [view, title, initialData, retry]);
  const loading = !data && !error;
  const facilities = data?.facilities ?? [];
  const facilityName = (id: string) => facilities.find(f => f.id === id)?.name || "Assigned facility";
  const matches = (id: string) => !facilityId || facilityId === id;
  const allPeople = (data?.people ?? []).filter(p => matches(p.facility_id));
  const people = allPeople.filter(p => [personName(p), p.job_role, p.status, facilityName(p.facility_id)].join(" ").toLowerCase().includes(search.toLowerCase()) && (filter === "all" || (p.status || p.assignment_status) === filter));
  const candidates = allPeople.filter(p => p.kind === "applicant");
  const workers = allPeople.filter(p => p.kind === "worker");
  const managers = (data?.managers ?? []).filter(m => !m.facility_id || matches(m.facility_id));
  const count = (value: number) => data ? value : "—";
  const entries = (data?.timesheetEntries ?? []).filter(e => matches(e.facility_id) && (!week || e.work_date >= week && e.work_date <= weekEnd(week)));
  const statuses = [...new Set(allPeople.filter(p => p.kind === (view === "candidates" ? "applicant" : "worker")).map(p => p.status || p.assignment_status))];
  const viewOnly = <span className="inline-flex items-center gap-1 text-xs text-[#64748B]"><LockKeyhole className="h-3 w-3" aria-hidden />View-only access</span>;
  let content: ReactNode;
  switch (view) {
    case "staff-requests":
      content = <>
        <Summary items={[{label:"Open requests",value:"—",detail:"Awaiting shared staffing records"},{label:"Pending HR approval",value:"—",detail:"Approval status has not been connected"},{label:"Filled positions",value:"—",detail:"Approved placements for your facilities"}]} />
        <div className="flex flex-wrap items-center justify-between gap-3"><Tabs label="Request status" items={[["all","All"],["pending","Pending HR"],["approved","Approved"],["other","Other"]]} value={filter} onChange={setFilter} /><button type="button" disabled title="This account has view-only access" className={button}>+ New request</button></div>
        <DataTable headers={["Request","Facility","Position","Qty","Dates","Rate","Submitted by","Status"]} rows={[]} loading={loading} empty="Staffing request records are not connected to the client portal yet. Contact your staffing team for requests at your assigned facilities." />
      </>;
      break;
    case "candidates":
    case "assignments": {
      const candidateView = view === "candidates";
      const rows = people.filter(p => p.kind === (candidateView ? "applicant" : "worker"));
      content = <>
        <Summary items={[{label:candidateView ? "Assigned candidates" : "Assigned workers",value:count(unique((candidateView ? candidates : workers).map(p=>p.person_id))),detail:"People in your current facility scope",icon:Users},{label:"Assigned facilities",value:count(facilities.filter(f=>matches(f.id)).length),detail:"Locations you can access",icon:Building2},{label:"Facility contacts",value:count(unique(managers.map(m=>m.user_id))),detail:"Active facility managers",icon:ShieldCheck}]} />
        <div className="flex flex-wrap items-center gap-3"><input type="search" aria-label="Search people" placeholder="Search name, role, or status" value={search} onChange={e=>setSearch(e.target.value)} className={`${input} w-full sm:max-w-xs`} /><label className="text-sm text-[#64748B]">Status <select aria-label="Filter by status" value={filter} onChange={e=>setFilter(e.target.value)} className={input}><option value="all">All statuses</option>{statuses.map(s=><option key={s} value={s}>{s}</option>)}</select></label>{viewOnly}</div>
        <DataTable headers={[candidateView ? "Candidate" : "Worker","Facility","Position","Assigned","Status","Action"]} rows={rows.map(p=>({id:p.id,cells:[<span key="name" className="font-medium text-[#012352]">{personName(p)}</span>,facilityName(p.facility_id),p.job_role||"—",date(p.assigned_at),<Badge key="status">{p.status||p.assignment_status}</Badge>,<button key="profile" type="button" onClick={()=>setPerson(p)} className={button}>{candidateView ? "View candidate" : "View worker"}</button>]}))} loading={loading} empty={`No ${candidateView ? "candidates" : "worker assignments"} match your assigned facilities and filters.`} />
        {!candidateView && <section className="space-y-3"><h2 className="text-base font-semibold text-[#012352]">Extension and change requests</h2><p className="text-sm text-[#64748B]">Contact your staffing team to request an assignment extension or change.</p><DataTable headers={["Request","Worker","Type","New end","Reason","Requested by","Status"]} rows={[]} empty="Assignment change requests are not connected to this portal yet." /></section>}
      </>;
      break;
    }
    case "timesheets":
      content = <>
        <Summary items={[{label:"Total hours",value:data ? hours(entries.reduce((s,e)=>s+e.regular_minutes+e.overtime_minutes,0)) : "—",detail:"Worked time in the selected facility and period",icon:Clock3},{label:"Regular hours",value:data ? hours(entries.reduce((s,e)=>s+e.regular_minutes,0)) : "—",detail:"Facility-specific daily entries"},{label:"Overtime hours",value:data ? hours(entries.reduce((s,e)=>s+e.overtime_minutes,0)) : "—",detail:"Overtime recorded for these facilities"}]} />
        <div className="flex flex-wrap items-center gap-3"><label className="text-sm text-[#64748B]">Week starting <input type="date" aria-label="Week starting" value={week} onChange={e=>setWeek(e.target.value ? monday(e.target.value) : "")} className={input} /></label><button type="button" aria-label="Previous week" onClick={()=>setWeek(moveWeek(week||monday(new Date().toISOString().slice(0,10)),-7))} className={button}><ChevronLeft className="h-4 w-4" aria-hidden /></button><button type="button" aria-label="Next week" onClick={()=>setWeek(moveWeek(week||monday(new Date().toISOString().slice(0,10)),7))} className={button}><ChevronRight className="h-4 w-4" aria-hidden /></button>{week && <button type="button" onClick={()=>setWeek("")} className={button}>All recent entries</button>}{viewOnly}</div>
        <p className="text-xs text-[#64748B]">Latest 200 daily entries. Only time recorded at your assigned facilities is included; approval and billing status are not shared here.</p>
        <DataTable headers={["Worker","Facility","Work date","Regular","Overtime","Breaks"]} rows={entries.map(e=>({id:e.id,cells:[personName(data?.people.find(p=>p.kind==="worker"&&p.person_id===e.worker_id)),facilityName(e.facility_id),e.work_date,hours(e.regular_minutes),hours(e.overtime_minutes),hours(e.break_minutes)]}))} loading={loading} empty="No timesheet entries for workers in your assigned facilities for this period." />
      </>;
      break;
    case "invoices":
      content = <>
        <Summary items={[{label:"Invoice total",value:"—",detail:"Client billing has not been connected"},{label:"Outstanding",value:"—",detail:"Issued invoices awaiting payment"},{label:"Disputed",value:"—",detail:"Invoice lines under review"}]} />
        <div className="flex flex-wrap items-center justify-between gap-3"><Tabs label="Invoice status" items={[["all","All invoices"],["issued","Issued"],["paid","Paid"],["disputed","Disputed"]]} value={filter} onChange={setFilter} /><button type="button" disabled title="No shared invoices available" className={button}><Download className="h-4 w-4" aria-hidden />Download invoice</button></div>
        <DataTable headers={["Invoice","Service period","Issued","Due","Lines","Total","Status"]} rows={[]} loading={loading} empty="Invoice records are not connected to the client portal yet. Contact your staffing team for billing for your assigned facilities." />
      </>;
      break;
    case "reports": {
      const headers=report==="hours" ? ["Facility","Regular hours","Overtime hours","Total hours"] : ["Facility","Candidates","Workers","Facility managers"];
      const reportRows=facilities.filter(f=>matches(f.id)).map(f=>{
        const time=(data?.timesheetEntries??[]).filter(e=>e.facility_id===f.id);
        const reg=time.reduce((s,e)=>s+e.regular_minutes,0),ot=time.reduce((s,e)=>s+e.overtime_minutes,0);
        return {id:f.id,cells:report==="hours" ? [f.name,hours(reg),hours(ot),hours(reg+ot)] : [f.name,unique(candidates.filter(p=>p.facility_id===f.id).map(p=>p.person_id)),unique(workers.filter(p=>p.facility_id===f.id).map(p=>p.person_id)),unique(managers.filter(m=>m.facility_id===f.id).map(m=>m.user_id))]};
      });
      const available=report==="workforce"||report==="hours";
      content=<>
        <div className="flex flex-wrap items-center justify-between gap-3"><Tabs label="Report type" items={reportTabs} value={report} onChange={setReport} /><button type="button" disabled={!available||!data||!reportRows.length} onClick={()=>exportRowsAsCsv(reportRows,headers.map((h,i)=>({header:h,value:row=>row.cells[i]})),`client-${report}-report.csv`)} className={button}><Download className="h-4 w-4" aria-hidden />Export CSV</button></div>
        <Summary items={[{label:"Assigned facilities",value:count(facilities.filter(f=>matches(f.id)).length),detail:"Only your authorized locations",icon:Building2},{label:"Workers",value:count(unique(workers.map(p=>p.person_id))),detail:"Distinct workers in the selected scope",icon:Users},{label:"Candidates",value:count(unique(candidates.map(p=>p.person_id))),detail:"Distinct candidates in the selected scope"}]} />
        <h2 className="text-base font-semibold text-[#012352]">{reportTabs.find(([key])=>key===report)?.[1]}</h2>
        {available ? <><p className="text-xs text-[#64748B]">{report==="hours" ? "Hours are calculated from the latest 200 daily entries for your assigned workers and facilities." : "Current facility assignments. A person assigned to multiple facilities appears in each facility's count."}</p><DataTable headers={headers} rows={reportRows} loading={loading} empty="No assigned facilities to report on." /></> : <DataTable headers={report==="requests" ? ["Status","Requests","Positions"] : ["Facility","Period","Spend","Budget"]} rows={[]} empty={report==="requests" ? "Staffing request reporting is not connected yet." : "Spend and budget reporting is not connected yet. Billing data is not shared with this portal."} />}
      </>;
      break;
    }
    case "users-roles":
      content=<>
        <Summary items={[{label:"Your role",value:"Client",detail:"Read-only client portal access",icon:ShieldCheck},{label:"Facility contacts",value:count(unique(managers.map(m=>m.user_id))),detail:"Managers for your selected facilities",icon:Users},{label:"Facility scope",value:count(facilities.filter(f=>matches(f.id)).length),detail:"Assigned by your administrator",icon:Building2}]} />
        <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-[#64748B]">Contact your administrator to add users or change roles and facility access.</p><button type="button" disabled title="Only an administrator can manage users" className={button}>+ Add user</button></div>
        <DataTable headers={["User","Role","Facility scope","Access","Status"]} rows={[...(data?.portalUser ? [{id:data.portalUser.id,cells:[<span key="self" className="font-medium text-[#012352]">{personName(data.portalUser)} <span className="text-xs text-[#64748B]">(you)</span></span>,<Badge key="role">Client</Badge>,facilities.map(f=>f.name).join(", ")||"No assigned facilities","View only",<Badge key="status">Active</Badge>]}] : []),...managers.map(m=>({id:`${m.user_id}:${m.facility_id}`,cells:[personName(m),<Badge key="role">Facility Manager</Badge>,m.facility_id ? facilityName(m.facility_id) : "Assigned facilities","Facility contact",<Badge key="status">Active</Badge>]}))]} loading={loading} empty="No client account or facility contacts available." />
        <p className="text-xs text-[#64748B]">This view shows your account and active facility contacts. User management remains with your administrator.</p>
      </>;
      break;
    case "audit-log": {
      const events=(data?.activity??[]).filter(e=>matches(e.facility_id)&&(filter==="all"||eventCategory(e.action)===filter)&&[e.action,facilityName(e.facility_id)].join(" ").toLowerCase().includes(search.toLowerCase()));
      content=<>
        <div className="flex flex-wrap gap-3"><label className="text-sm text-[#64748B]">Activity <select aria-label="Filter audit activity" value={filter} onChange={e=>setFilter(e.target.value)} className={input}><option value="all">All activity</option><option value="assignments">Assignments</option><option value="users">Users & access</option></select></label><input type="search" aria-label="Search audit log" placeholder="Search event or facility" value={search} onChange={e=>setSearch(e.target.value)} className={input} /></div>
        <p className="text-xs text-[#64748B]">Latest 200 access and assignment events. Entries are read-only; private event details are not exposed.</p>
        <DataTable headers={["When","Facility","Action","Category"]} rows={events.map(e=>({id:e.id,cells:[new Date(e.occurred_at).toLocaleString(),facilityName(e.facility_id),eventLabel(e.action),<Badge key="category">{eventCategory(e.action)==="assignments" ? "Assignments" : "Users & access"}</Badge>]}))} loading={loading} empty="No audit events for your assigned facilities match these filters." />
      </>;
      break;
    }
  }
  return <main className="min-w-0 space-y-5 bg-[#F8FAFC] px-4 py-5 text-[#0F172A] sm:px-6 lg:px-8">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-semibold tracking-tight text-[#012352]">{title}</h1><p className="mt-2 text-sm text-[#64748B]">{subtitles[view]}</p></div><Badge>Client Portal · View only</Badge></div>
    {loading && <p role="status" className="text-sm text-[#64748B]">Loading {title.toLowerCase()}…</p>}
    {error ? <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"><p>{error}</p><button type="button" onClick={()=>{setError("");setRetry(n=>n+1);}} className={button}><RefreshCw className="h-4 w-4" aria-hidden />Try again</button></div> : <>
      {data && <p className="text-sm text-[#64748B]">{data.client?.name||"Client Portal"} · Your assigned facilities</p>}
      <div className="flex flex-wrap items-center justify-between gap-3"><label className="text-sm text-[#475569]">Facility <select aria-label="Filter by facility" value={facilityId} onChange={e=>{setFacilityId(e.target.value);setPerson(null);}} className={input}><option value="">All assigned facilities</option>{facilities.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>{data && !facilities.length && <p className="text-sm text-[#7A5719]">No facilities assigned. Contact your administrator for access.</p>}</div>
      {content}
      {person && <FacilityPersonProfile key={`${person.facility_id}:${person.person_id}`} person={person} onClose={()=>setPerson(null)} />}
    </>}
  </main>;
}

function monday(value: string) { const d=new Date(`${value}T00:00:00Z`); d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7)); return d.toISOString().slice(0,10); }
function moveWeek(value: string,days: number) { const d=new Date(`${value}T00:00:00Z`); d.setUTCDate(d.getUTCDate()+days); return d.toISOString().slice(0,10); }
function weekEnd(value: string) { return moveWeek(value,6); }
function eventCategory(action: string) { return action.startsWith("facility_people.") ? "assignments" : "users"; }
function eventLabel(action: string) {
  const labels: Record<string,string>={"facility_people.insert":"Person assigned","facility_people.update":"Assignment updated","facility_people.delete":"Person unassigned","facility_manager_facilities.insert":"Facility access granted","facility_manager_facilities.update":"Facility access updated","facility_manager_facilities.delete":"Facility access removed","facility.client_changed":"Facility client changed"};
  return labels[action]||action.replaceAll("_"," ").replaceAll("."," · ");
}
