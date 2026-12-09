"use client";

import { useEffect, useState } from "react";
import FacilityRoster from "@/app/admin_recruiter/facilities/FacilityRoster";
import FacilityCard from "./FacilityCard";
import ClientFacilityDashboard from "./ClientFacilityDashboard";
import { Search } from "lucide-react";
import { CANDIDATES_PAGE_TITLE_CLASS, CANDIDATES_PAGE_TITLE_STYLE, CANDIDATES_PAGE_SUBTITLE_CLASS, CANDIDATES_PAGE_SUBTITLE_STYLE } from "@/app/admin_recruiter/candidates/candidates-typography";
import type { FacilityWorkspace, WorkspaceFacility } from "@/lib/facilities/workspace-types";

export default function FacilityManagerFacilities({ clientOnly = false }: { clientOnly?: boolean }) {
  const [workspace, setWorkspace] = useState<FacilityWorkspace | null>(null);
  const [facilities, setFacilities] = useState<WorkspaceFacility[]>([]);
  const [selected, setSelected] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/admin/facility-portal", { cache: "no-store", signal: controller.signal });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Unable to load facilities");
        if (!controller.signal.aborted) { setWorkspace(payload); setFacilities(payload.facilities); setError(""); setSelected(current => payload.facilities.some((f: WorkspaceFacility) => f.id === current) ? current : ""); }
      } catch (e) { if (!controller.signal.aborted) { setWorkspace(null); setFacilities([]); setError(e instanceof Error ? e.message : "Unable to load facilities"); } }
    }
    void load();
    const refresh = () => void load();
    window.addEventListener("focus", refresh);
    const interval = window.setInterval(refresh, 30000);
    return () => { controller.abort(); window.clearInterval(interval); window.removeEventListener("focus", refresh); };
  }, []);
  const visible = facilities.filter(f => [f.name, f.address].join(" ").toLowerCase().includes(search.toLowerCase()));
  if (clientOnly) return <ClientFacilityDashboard workspace={workspace} error={error} selected={selected} onSelect={setSelected} />;
  return <div className="min-w-0 space-y-5 overflow-x-hidden px-4 pb-6 pt-4 sm:px-5 sm:pb-8 sm:pt-5 lg:px-8">
    <div>
      <h1 className={CANDIDATES_PAGE_TITLE_CLASS} style={CANDIDATES_PAGE_TITLE_STYLE}>Locations</h1>
      <p className={CANDIDATES_PAGE_SUBTITLE_CLASS} style={CANDIDATES_PAGE_SUBTITLE_STYLE}>View your assigned facilities, applicants, and workers</p>
    </div>
    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="relative w-full sm:max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" aria-hidden />
        <input type="search" className="h-11 w-full rounded-lg border border-[#D8E0EA] bg-white py-2 pl-9 pr-3 text-base text-black outline-none placeholder:text-[#94A3B8] focus:border-(--brand-primary) sm:h-10 sm:text-sm" aria-label="Search facilities" placeholder="Search locations" value={search} onChange={e => setSearch(e.target.value)} />
      </div>
      <span className="text-sm text-[#64748B]">{visible.length} facilities</span>
    </div>
    <section className="rounded-xl border border-[#E5E7EB] bg-white p-3 sm:p-4 lg:p-5">
      <h2 className="mb-4 text-lg font-semibold text-[#111827]">My Facilities</h2>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{visible.map(f => <FacilityCard key={f.id} facility={f} selected={selected === f.id} onClick={() => setSelected(f.id)}>
        <span className="rounded-full bg-[#ECFDF5] px-2 py-1 text-[#047857]">{!clientOnly && f.can_manage_assignments ? "Can manage assignments" : "Read only"}</span>
      </FacilityCard>)}</div>
      {facilities.length === 0 && !error && <p className="rounded-lg border border-dashed border-[#D1D5DB] bg-[#F9FAFB] px-4 py-8 text-center text-sm text-[#6B7280]">No facilities assigned. Contact your administrator for access.</p>}
      {facilities.length > 0 && visible.length === 0 && <p className="text-sm text-[#6B7280]">No facilities match your search.</p>}
    </section>
    {selected && <button type="button" className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]" onClick={() => setSelected("")}>Show all assigned facilities</button>}
    <FacilityRoster key={selected} manager clientOnly={clientOnly} facilityId={selected || undefined} />
  </div>;
}
