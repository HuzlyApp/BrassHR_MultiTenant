"use client";

import { useEffect, useState } from "react";
import FacilityRoster from "@/app/admin_recruiter/facilities/FacilityRoster";
import type { WorkspaceFacility } from "@/lib/facilities/workspace-types";

export default function MyFacilitiesPage() {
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
        if (!controller.signal.aborted) { setFacilities(payload.facilities); setError(""); setSelected(current => payload.facilities.some((f: WorkspaceFacility) => f.id === current) ? current : ""); }
      } catch (e) { if (!controller.signal.aborted) { setFacilities([]); setError(e instanceof Error ? e.message : "Unable to load facilities"); } }
    }
    void load();
    const refresh = () => void load();
    window.addEventListener("focus", refresh);
    const interval = window.setInterval(refresh, 30000);
    return () => { controller.abort(); window.clearInterval(interval); window.removeEventListener("focus", refresh); };
  }, []);
  return <div className="space-y-5 p-4 md:p-8">
    <h1 className="text-2xl font-semibold">My Facilities</h1>
    <input className="w-full rounded-lg border px-3 py-2 md:max-w-lg" aria-label="Search my facilities" placeholder="Search facilities" value={search} onChange={e => setSearch(e.target.value)} />
    {error && <p role="alert" className="text-red-700">{error}</p>}
    <div className="grid gap-3 md:grid-cols-3">{facilities.filter(f => [f.name,f.address].join(" ").toLowerCase().includes(search.toLowerCase())).map(f => <button type="button" key={f.id} aria-pressed={selected === f.id} onClick={() => setSelected(f.id)}
      className={`rounded-xl border bg-white p-4 text-left ${selected === f.id ? "border-[var(--brand-primary)] ring-1 ring-[var(--brand-primary)]" : "border-slate-200"}`}>
      <span className="block font-semibold">{f.name}</span><span className="mt-1 block text-sm text-slate-600">{f.address || "No address"}</span>
    </button>)}</div>
    {facilities.length === 0 && !error && <p className="text-slate-600">No facilities assigned. Contact your administrator for access.</p>}
    <button type="button" className="text-sm underline" onClick={() => setSelected("")}>Show all authorized facilities</button>
    <FacilityRoster key={selected} manager facilityId={selected || undefined} />
  </div>;
}
