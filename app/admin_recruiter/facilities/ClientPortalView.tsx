"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Download, LockKeyhole, RefreshCw, Users, Building2, Clock3, ShieldCheck } from "lucide-react";
import { CLIENT_PORTAL_VIEWS, type ClientPortalView as View } from "@/lib/facilities/client-portal-nav";
import { currentClientScheduleRange, type ClientPortalData } from "@/lib/facilities/client-portal-data";
import { exportRowsAsCsv } from "@/lib/admin/export-list-download";
import ClientScheduleView from "@/app/admin_recruiter/facilities/ClientScheduleView";
import FacilityPersonProfile from "@/app/admin_recruiter/my-facilities/FacilityPersonProfile";
import type { RosterPerson } from "@/lib/facilities/workspace-types";
import { commercialReport, lineTotal, money, requestStatus } from "@/lib/facilities/client-commercial-data";

const button = "inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[color:var(--brand-secondary,#012352)] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";
const input = "min-h-9 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]";
const personName = (p?: { first_name: string | null; last_name: string | null }) => p ? [p.first_name, p.last_name].filter(Boolean).join(" ") || "Unnamed person" : "Assigned worker";
const date = (value?: string | null) => value ? value.slice(0, 10) : "—";
const hours = (minutes: number) => `${(minutes / 60).toFixed(2)} h`;
const unique = (values: string[]) => new Set(values).size;
const subtitles: Record<View, string> = {
  "staff-requests": "Requests for temporary staff and their approval status.",
  schedule: "Weekly shift coverage and today's scheduled roster across your assigned facilities.",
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
  return (
    <span
      className="inline-flex rounded-md px-2 py-1 text-xs font-medium"
      style={{
        backgroundColor: "color-mix(in srgb, var(--brand-secondary,#012352) 10%, white)",
        color: "var(--brand-secondary,#012352)",
      }}
    >
      {children}
    </span>
  );
}
function Summary({ items }: { items: { label: string; value: ReactNode; detail: string; icon?: typeof Users }[] }) {
  return <section aria-label="Page summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{items.map(({ label, value, detail, icon: Icon }) => <div key={label} className="rounded-xl border border-[#E2E8F0] bg-white p-5"><div className="flex items-center justify-between gap-2"><h2 className="text-sm font-medium text-[#64748B]">{label}</h2>{Icon && <Icon className="h-4 w-4 text-[var(--brand-primary,#BC8B41)]" aria-hidden />}</div><p className="mt-2 text-2xl font-semibold text-[color:var(--brand-secondary,#012352)]">{value}</p><p className="mt-1 text-xs leading-5 text-[#64748B]">{detail}</p></div>)}</section>;
}
function Tabs({ label, items, value, onChange }: { label: string; items: readonly (readonly [string, string])[]; value: string; onChange: (value: string) => void }) {
  return <div role="group" aria-label={label} className="flex flex-wrap gap-2">{items.map(([key, name]) => <button type="button" key={key} aria-pressed={value === key} onClick={() => onChange(key)} style={value === key ? { borderColor: "var(--brand-primary,#BC8B41)", backgroundColor: "color-mix(in srgb, var(--brand-primary,#BC8B41) 10%, white)", color: "var(--brand-secondary,#012352)" } : undefined} className={button}>{name}</button>)}</div>;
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
  const initialScheduleRange = useMemo(() => currentClientScheduleRange(), []);
  const [scheduleRange, setScheduleRange] = useState(initialScheduleRange);
  const [scheduleRefreshing, setScheduleRefreshing] = useState(false);
  const onScheduleRangeChange = useCallback((start: string, end: string) => {
    setScheduleRange((current) => (current.start === start && current.end === end ? current : { start, end }));
  }, []);
  const [month, setMonth] = useState(new Date().toISOString().slice(0,7));
  const [invoiceId, setInvoiceId] = useState("");
  const [requestId, setRequestId] = useState("");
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
        const params = new URLSearchParams({ view });
        if (view === "schedule") {
          params.set("start", scheduleRange.start);
          params.set("end", scheduleRange.end);
        }
        const response = await fetch(`/api/admin/facility-portal?${params.toString()}`, { cache: "no-store", signal: AbortSignal.any([controller.signal, request.signal]) });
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
      } finally { window.clearTimeout(timeout); pending = false; setScheduleRefreshing(false); }
    }
    const scheduleRangeChanged = view === "schedule" && (scheduleRange.start !== initialScheduleRange.start || scheduleRange.end !== initialScheduleRange.end);
    if (initialData === undefined || retry > 0 || scheduleRangeChanged) {
      if (scheduleRangeChanged) setScheduleRefreshing(true);
      void load();
    }
    const refresh = () => void load();
    window.addEventListener("focus", refresh);
    const interval = window.setInterval(refresh, 30000);
    return () => { controller.abort(); window.clearInterval(interval); window.removeEventListener("focus", refresh); };
  }, [view, title, initialData, retry, scheduleRange, initialScheduleRange]);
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
  const commercial=data?.commercial??{staffRequests:[],invoices:[],budgets:[]};
  const requests=commercial.staffRequests.filter(r=>matches(r.facility_id));
  const invoices=commercial.invoices.map(i=>({...i,lines:i.lines.filter(l=>matches(l.facility_id))})).filter(i=>i.lines.length);
  const entries = (data?.timesheetEntries ?? []).filter(e => matches(e.facility_id) && (!week || e.work_date >= week && e.work_date <= weekEnd(week)));
  const statuses = [...new Set(allPeople.filter(p => p.kind === (view === "candidates" ? "applicant" : "worker")).map(p => p.status || p.assignment_status))];
  const isViewOnlyMode =
    view === "schedule"
      ? data?.portalRole === "view_only" ||
        (!data?.clientPermissions?.canCreateShifts &&
          !data?.clientPermissions?.canEditShifts &&
          !data?.clientPermissions?.canCancelShifts &&
          data?.clientPermissions?.approveAssignmentsMode === "off" &&
          !data?.clientPermissions?.canFlagAttendance &&
          !data?.clientPermissions?.canRateWorkers)
      : true;
  const viewOnly = <span className="inline-flex items-center gap-1 text-xs text-[#64748B]"><LockKeyhole className="h-3 w-3" aria-hidden />View-only access</span>;
  let content: ReactNode;
  switch (view) {
    case "schedule":
      content = (
        <ClientScheduleView
          shifts={data?.scheduleShifts ?? []}
          attendanceLogs={data?.attendanceLogs ?? []}
          selectedFacilityId={facilityId}
          facilities={facilities}
          departments={data?.departments ?? []}
          clientPermissions={data?.clientPermissions}
          portalRole={data?.portalRole}
          pendingApprovalsCount={data?.pendingApprovalsCount ?? 0}
          notifications={data?.notifications ?? []}
          loading={loading || scheduleRefreshing}
          onVisibleRangeChange={onScheduleRangeChange}
          onRefresh={() => setRetry((n) => n + 1)}
        />
      );
      break;
    case "staff-requests": {
      const selected=requests.find(r=>r.id===requestId);
      content = <>
        <Summary items={[{label:"Open requests",value:count(requests.filter(r=>['open','paused','pending_approval'].includes(r.status)).length),detail:"Requests in your selected facilities"},{label:"Pending HR approval",value:count(requests.filter(r=>requestStatus(r)==='pending').length),detail:"Awaiting staffing approval"},{label:"Filled positions",value:count(requests.reduce((n,r)=>n+r.filled_positions,0)),detail:"Filled positions recorded by your staffing team"}]} />
        <div className="flex flex-wrap items-center justify-between gap-3"><Tabs label="Request status" items={[["all","All"],["pending","Pending HR"],["approved","Approved"],["other","Other"]]} value={filter} onChange={setFilter} /><button type="button" disabled title="This account has view-only access" className={button}>+ New request</button></div>
        <input type="search" aria-label="Search staff requests" placeholder="Search request or position" value={search} onChange={e=>setSearch(e.target.value)} className={input} />
        <DataTable headers={["Request","Facility","Position","Qty","Start date","Bill rate","Submitted","Status"]} rows={requests.filter(r=>(filter==='all'||requestStatus(r)===filter)&&[r.title,r.job_number,facilityName(r.facility_id)].join(' ').toLowerCase().includes(search.toLowerCase())).map(r=>({id:r.id,cells:[<button key="open" type="button" onClick={()=>setRequestId(r.id)} className={button}>{r.job_number||r.id.slice(0,8)}</button>,facilityName(r.facility_id),r.title,r.positions_count,date(r.target_start_date),r.bill_rate==null?'—':`${money(Number(r.bill_rate),r.currency||'USD')} / ${r.rate_unit||'hour'}`,date(r.created_at),<Badge key="status">{r.status.replaceAll('_',' ')}</Badge>]}))} loading={loading} empty="No staff requests match your assigned facilities and filters." />
        {selected&&<section aria-label="Staff request detail" className="space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-5"><div className="flex justify-between gap-3"><h2 className="font-semibold">{selected.title}</h2><button type="button" className={button} onClick={()=>setRequestId('')}>Close request</button></div><p>{facilityName(selected.facility_id)} · {selected.positions_count} positions · {selected.status.replaceAll('_',' ')}</p><p className="whitespace-pre-wrap text-sm">{selected.public_description||'Contact your staffing team for further request details.'}</p>{viewOnly}</section>}
      </>;
      break;
    }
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
    case "invoices": {
      const visible=invoices.filter(i=>filter==='all'||i.status===filter);
      const selected=visible.find(i=>i.id===invoiceId);
      const totals=(status?:string)=>{
        const grouped=new Map<string,number>();for(const i of invoices.filter(i=>i.status!=='void'&&(!status||i.status===status)))grouped.set(i.currency,(grouped.get(i.currency)??0)+Math.round(lineTotal(i.lines)*100));
        return data?([...grouped].map(([currency,cents])=>money(cents/100,currency)).join(' · ')||'—'):'—';
      };
      const download=()=>{if(selected)exportRowsAsCsv(selected.lines,[{header:'Invoice',value:()=>selected.invoice_number},{header:'Facility',value:l=>facilityName(l.facility_id)},{header:'Service date',value:l=>l.service_date},{header:'Description',value:l=>l.description},{header:'Quantity',value:l=>l.quantity},{header:'Unit rate',value:l=>l.unit_rate},{header:'Amount',value:l=>l.amount},{header:'Currency',value:()=>selected.currency}],`invoice-${selected.invoice_number}.csv`);};
      content = <>
        <Summary items={[{label:"Invoice total",value:totals(),detail:"Non-void invoice lines in your selected facilities"},{label:"Outstanding",value:totals('issued'),detail:"Issued invoice lines awaiting payment"},{label:"Disputed",value:totals('disputed'),detail:"Lines on invoices marked disputed"}]} />
        <div className="flex flex-wrap items-center justify-between gap-3"><Tabs label="Invoice status" items={[["all","All invoices"],["issued","Issued"],["paid","Paid"],["disputed","Disputed"],["void","Void"]]} value={filter} onChange={setFilter} /><button type="button" disabled={!selected} onClick={download} title="Select an invoice to download its visible lines as CSV" className={button}><Download className="h-4 w-4" aria-hidden />Download invoice CSV</button></div>
        <p className="text-xs text-[#64748B]">Amounts and downloads include only lines for your selected, assigned facilities. Draft invoices are not shared.</p>
        <DataTable headers={["Invoice","Service period","Issued","Due","Lines","Total","Status"]} rows={visible.map(i=>({id:i.id,cells:[<button key="open" type="button" onClick={()=>setInvoiceId(i.id)} className={button}>{i.invoice_number}</button>,`${i.service_start} – ${i.service_end}`,i.issued_at,i.due_at,i.lines.length,money(lineTotal(i.lines),i.currency),<Badge key="status">{i.status}</Badge>]}))} loading={loading} empty="No issued invoices match your assigned facilities and filters." />
        {selected&&<section aria-label="Invoice lines" className="space-y-3"><h2 className="font-semibold">{selected.invoice_number} · Visible invoice lines</h2><DataTable headers={['Facility','Service date','Description','Quantity','Unit rate','Amount']} rows={selected.lines.map(l=>({id:l.id,cells:[facilityName(l.facility_id),l.service_date,l.description,l.quantity,money(Number(l.unit_rate),selected.currency),money(Number(l.amount),selected.currency)]}))} empty="No invoice lines in this scope." /></section>}
      </>;
      break;
    }
    case "reports": {
      let headers=report==="hours" ? ["Facility","Regular hours","Overtime hours","Total hours"] : ["Facility","Candidates","Workers","Facility managers"];
      let reportRows: {id:string;cells:(string|number)[] }[]=facilities.filter(f=>matches(f.id)).map(f=>{
        const time=(data?.timesheetEntries??[]).filter(e=>e.facility_id===f.id);
        const reg=time.reduce((s,e)=>s+e.regular_minutes,0),ot=time.reduce((s,e)=>s+e.overtime_minutes,0);
        return {id:f.id,cells:report==="hours" ? [f.name,hours(reg),hours(ot),hours(reg+ot)] : [f.name,unique(candidates.filter(p=>p.facility_id===f.id).map(p=>p.person_id)),unique(workers.filter(p=>p.facility_id===f.id).map(p=>p.person_id)),unique(managers.filter(m=>m.facility_id===f.id).map(m=>m.user_id))]};
      });
      if(['spend','trend','requests'].includes(report)){
        const financial=commercialReport(commercial,facilities.filter(f=>matches(f.id)).map(f=>f.id),report,month);
        headers=financial.headers;reportRows=financial.rows.map(row=>({...row,cells:row.cells.map((cell,i)=>report==='spend'&&i===0?facilityName(String(cell)):cell)}));
      }
      content=<>
        <div className="flex flex-wrap items-center justify-between gap-3"><Tabs label="Report type" items={reportTabs} value={report} onChange={setReport} /><button type="button" disabled={!data||!reportRows.length} onClick={()=>exportRowsAsCsv(reportRows,headers.map((h,i)=>({header:h,value:row=>row.cells[i]})),`client-${report}-report.csv`)} className={button}><Download className="h-4 w-4" aria-hidden />Export CSV</button></div>
        {report==='spend'&&<label className="text-sm text-[#64748B]">Budget month <input type="month" aria-label="Budget month" value={month} onChange={e=>setMonth(e.target.value||new Date().toISOString().slice(0,7))} className={input} /></label>}
        <Summary items={[{label:"Assigned facilities",value:count(facilities.filter(f=>matches(f.id)).length),detail:"Only your authorized locations",icon:Building2},{label:"Workers",value:count(unique(workers.map(p=>p.person_id))),detail:"Distinct workers in the selected scope",icon:Users},{label:"Candidates",value:count(unique(candidates.map(p=>p.person_id))),detail:"Distinct candidates in the selected scope"}]} />
        <h2 className="text-base font-semibold text-[#012352]">{reportTabs.find(([key])=>key===report)?.[1]}</h2>
        <p className="text-xs text-[#64748B]">{report==='hours'?'Hours are calculated from the latest 200 daily entries for your assigned workers and facilities.':report==='spend'||report==='trend'?'Spend uses issued, paid, and disputed invoice lines by service month. Draft and void invoices are excluded. Currencies are reported separately; a missing budget is shown as Not set.':report==='requests'?'Current non-draft staffing requests for your assigned facilities, grouped by status.':'Current facility assignments. A person assigned to multiple facilities appears in each facility count.'}</p>
        <DataTable headers={headers} rows={reportRows} loading={loading} empty="No records match your assigned facilities and selected period." />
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
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-semibold tracking-tight text-[#012352]">{title}</h1><p className="mt-2 text-sm text-[#64748B]">{subtitles[view]}</p></div><Badge>{isViewOnlyMode ? "Client Portal · View only" : data?.portalRole === "manager" ? "Client Manager" : "Client Portal"}</Badge></div>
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
