"use client";

import { useEffect, useId, useState } from "react";
import type { FacilityPersonDetail, RosterPerson } from "@/lib/facilities/workspace-types";

const tabs = ["Main Profile", "Resume", "Documents"] as const;

export default function FacilityPersonProfile({ person, onClose }: { person: RosterPerson; onClose: () => void }) {
  const [data, setData] = useState<FacilityPersonDetail | null>(null);
  const [tab, setTab] = useState<typeof tabs[number]>("Main Profile");
  const [error, setError] = useState("");
  const [tabLoading, setTabLoading] = useState(true);
  const id = useId();
  const endpoint = `/api/admin/facility-portal/people/${person.kind}/${encodeURIComponent(person.person_id)}?facilityId=${encodeURIComponent(person.facility_id)}`;
  const personView = tab === "Main Profile" ? "profile" : tab === "Resume" ? "resume" : "documents";

  useEffect(() => {
    const controller = new AbortController();
    let generation = 0;
    async function load() {
      const current = ++generation;
      setTabLoading(true);
      try {
        const response = await fetch(`${endpoint}&personView=${personView}`, { cache: "no-store", signal: controller.signal });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Unable to load profile");
        if (!controller.signal.aborted && current === generation) { setData(payload); setError(""); }
      } catch (e) {
        if (!controller.signal.aborted && current === generation) { setData(null); setError(e instanceof Error ? e.message : "Unable to load profile"); }
      } finally {
        if (!controller.signal.aborted && current === generation) setTabLoading(false);
      }
    }
    void load();
    const refresh = () => { if (document.visibilityState !== "hidden") void load(); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    const interval = window.setInterval(refresh, 30000);
    return () => { controller.abort(); window.clearInterval(interval); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [endpoint, personView]);

  return <section aria-label="Assigned person profile" className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 md:p-6">
    <button type="button" onClick={onClose} className="text-sm text-[var(--brand-primary)] underline">Back to list</button>
    {error ? <p role="alert" className="text-red-700">{error}</p> : !data ? <p role="status">Loading profile…</p> : <>
      <h2 className="text-xl font-semibold">{[data.profile.first_name, data.profile.last_name].filter(Boolean).join(" ") || "Unnamed person"}</h2>
      <div role="tablist" aria-label="Profile sections" className="flex flex-wrap gap-2 border-b pb-3">
        {tabs.map((label, index) => <button type="button" key={label} role="tab" id={`${id}-tab-${index}`} aria-controls={`${id}-panel`} aria-selected={tab === label}
          className={`rounded-lg px-4 py-2 text-sm ${tab === label ? "bg-[var(--brand-primary)] text-white" : "bg-slate-100 text-slate-700"}`} onClick={() => setTab(label)}>{label}</button>)}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${tabs.indexOf(tab)}`}>
        {tabLoading ? <p role="status">Loading selected section…</p> : tab === "Main Profile" ? <dl className="grid gap-5 sm:grid-cols-2">
          {([
            ["First name", data.profile.first_name], ["Last name", data.profile.last_name],
            ["Email", data.profile.email], ["Phone", data.profile.phone],
            ["Role", data.profile.job_role], ["Status", data.profile.status],
            ["Address", [data.profile.address1, data.profile.address2, data.profile.city, data.profile.state, data.profile.zip].filter(Boolean).join(", ")],
          ]).map(([label, value]) => <div key={label}><dt className="text-sm text-slate-500">{label}</dt><dd className="mt-1 break-words text-sm font-medium">{value || "—"}</dd></div>)}
        </dl> : <>
          <ul className="divide-y divide-slate-100">{data.files.filter(f => f.kind === (tab === "Resume" ? "resume" : "document")).map(file => <li key={file.id} className="flex items-center justify-between gap-4 py-3">
            <span className="min-w-0 break-all text-sm">{file.name}</span>
            <a className="shrink-0 text-sm text-[var(--brand-primary)] underline" href={`${endpoint}&file=${encodeURIComponent(file.id)}`} target="_blank" rel="noopener noreferrer" aria-label={`View ${file.name}`}>View</a>
          </li>)}</ul>
          {!data.files.some(f => f.kind === (tab === "Resume" ? "resume" : "document")) && <p className="py-4 text-sm text-slate-500">{tab === "Resume" ? "No resume on file." : "No documents on file."}</p>}
        </>}
      </div>
    </>}
  </section>;
}
