"use client";
import { useState } from "react";
import { Building2, Users, UserRoundCheck, ShieldCheck, Search, ArrowRight } from "lucide-react";
import type { FacilityWorkspace } from "@/lib/facilities/workspace-types";
import FacilityCard from "./FacilityCard";
import FacilityRoster from "./FacilityRoster";

export default function ClientFacilityDashboard({ workspace, error, selected, onSelect }: {
  workspace: FacilityWorkspace | null; error: string; selected: string; onSelect: (id: string) => void;
}) {
  const [search, setSearch] = useState("");
  const facilities = workspace?.facilities ?? [];
  const people = workspace?.people ?? [];
  const managers = workspace?.managers ?? [];
  const facility = facilities.find(f => f.id === selected);
  const visible = facilities.filter(f => [f.name, f.address].join(" ").toLowerCase().includes(search.toLowerCase()));
  const metrics = [
    { label: "Your facilities", value: facilities.length, hint: "Locations assigned to your account", icon: Building2 },
    { label: "Workers", value: new Set(people.filter(p => p.kind === "worker").map(p => p.person_id)).size, hint: "Across your assigned facilities", icon: UserRoundCheck },
    { label: "Candidates", value: new Set(people.filter(p => p.kind === "applicant").map(p => p.person_id)).size, hint: "Applicants assigned to your facilities", icon: Users },
    { label: "Facility managers", value: new Set(managers.map(m => m.user_id)).size, hint: "Your facility contacts", icon: ShieldCheck },
  ];
  return <div className="min-w-0 space-y-5 bg-[#F8FAFC] px-4 py-5 sm:px-6 lg:px-8">
    <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-semibold tracking-tight text-[#012352]">Dashboard</h1><span className="rounded-md bg-blue-50 px-3 py-1 text-xs font-medium text-[#012352]">Client Portal · Assigned facilities</span></div>
    {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</p> : !workspace ? <p role="status" className="rounded-xl border bg-white p-6 text-sm">Loading your dashboard…</p> : <>
      <section className="rounded-2xl px-6 py-7 text-white sm:px-7" style={{ background: "linear-gradient(110deg, #012352, #0b3a7a)" }}>
        <p className="text-xs font-semibold tracking-wide text-blue-200">{workspace.client?.name || "Client Portal"} · Your assigned facilities</p>
        <h2 className="mt-2 text-2xl font-semibold !text-white sm:text-3xl">Welcome to your client dashboard.</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-blue-100">View your facilities and the people assigned to them. Select a facility to see its managers, workers, and candidates.</p>
      </section>
      <section aria-label="Dashboard overview" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(({ label, value, hint, icon: Icon }) => <div key={label} className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5"><div className="flex items-center justify-between gap-2"><h2 className="text-sm font-medium text-[#64748B]">{label}</h2><Icon className="h-4 w-4 text-[#BC8B41]" aria-hidden /></div><p className="mt-2 text-3xl font-semibold text-[#012352]">{value}</p><p className="mt-2 text-xs leading-5 text-[#64748B]">{hint}</p></div>)}
      </section>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
        <section className="min-w-0 rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-base font-semibold text-[#012352]">Your facilities</h2><span className="text-xs text-[#64748B]">{facilities.length} assigned</span></div>
          <div className="relative mb-4"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" aria-hidden /><input type="search" aria-label="Search facilities" placeholder="Search your facilities" value={search} onChange={e => setSearch(e.target.value)} className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-white pl-9 pr-3 text-sm outline-none focus:border-[var(--brand-primary)]" /></div>
          <div className="grid gap-3 md:grid-cols-2">{visible.map(f => <FacilityCard key={f.id} facility={f} selected={selected === f.id} onClick={() => onSelect(f.id)}>
            <span>{people.filter(p => p.facility_id === f.id && p.kind === "worker").length} workers</span><span>{people.filter(p => p.facility_id === f.id && p.kind === "applicant").length} candidates</span><span className="inline-flex items-center gap-1 font-medium text-[var(--brand-primary)]">View facility<ArrowRight className="h-3 w-3" aria-hidden /></span>
          </FacilityCard>)}</div>
          {!facilities.length && <p className="rounded-lg border border-dashed p-5 text-center text-sm text-[#64748B]">No facilities assigned. Contact your administrator for access.</p>}
          {facilities.length > 0 && !visible.length && <p className="text-sm text-[#64748B]">No facilities match your search.</p>}
        </section>
        <section className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5"><h2 className="mb-4 text-base font-semibold text-[#012352]">Facility managers</h2><ul className="divide-y divide-[#F1F5F9]">{managers.map(m => <li key={`${m.user_id}-${m.facility_id || ""}`} className="py-3 first:pt-0"><p className="text-sm font-medium text-[#0F172A]">{[m.first_name, m.last_name].filter(Boolean).join(" ") || "Facility Manager"}</p><p className="mt-1 text-xs text-[#64748B]">{facilities.find(f => f.id === m.facility_id)?.name || "Assigned facility"}</p></li>)}</ul>{!managers.length && <p className="text-sm leading-6 text-[#64748B]">No facility managers assigned.</p>}</section>
      </div>
      {facility && <section className="space-y-4" aria-label="Selected facility"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-semibold text-[#012352]">{facility.name}</h2><p className="mt-1 text-sm text-[#64748B]">{facility.address || "No address on file"}{facility.phone ? ` · ${facility.phone}` : ""}</p></div><button type="button" onClick={() => onSelect("")} className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm">Back to overview</button></div><FacilityRoster key={facility.id} manager clientOnly facilityId={facility.id} /></section>}
    </>}
  </div>;
}
