"use client";
import { useEffect, useState } from "react";
import type { FacilityAccess } from "@/lib/facilities/workspace-types";

export type FacilityAccessValue = Pick<FacilityAccess, "clientId" | "facilities">;
export default function FacilityAccessEditor({ userId, value, onChange, readOnly = false }: { readOnly?: boolean; userId?: string; value: FacilityAccessValue; onChange: (next: FacilityAccessValue) => void }) {
  const [options, setOptions] = useState<FacilityAccess | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(userId ? `/api/admin/users/${userId}/facility-access` : "/api/admin/users/facility-options", { cache: "no-store", signal: controller.signal });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Could not load facility access");
        if (!controller.signal.aborted) { setOptions(payload); if (userId) onChange({ clientId: payload.clientId, facilities: payload.facilities.map((f: FacilityAccessValue["facilities"][number]) => ({ ...f, canManageAssignments: readOnly ? false : f.canManageAssignments })) }); }
      } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Could not load facility access"); }
    }
    void load();
    return () => controller.abort();
  }, [userId, onChange, readOnly]);
  if (error) return <p role="alert" className="text-sm text-red-700">{error}</p>;
  if (!options) return <p role="status" className="text-sm">Loading facility access…</p>;
  return <fieldset className="mt-4 space-y-3 rounded-lg border p-3">
    <legend className="px-1 text-sm font-semibold">Client and facility access</legend>
    <label className="block text-sm">Client<select required aria-label={readOnly ? "Client organization" : "Facility Manager client"} value={value.clientId ?? ""} onChange={e => onChange({ clientId: e.target.value || null, facilities: [] })} className="mt-1 block w-full rounded-lg border px-3 py-2">
      <option value="">Choose a client</option>{options.clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select></label>
    <p className="text-xs text-slate-600">Only checked facilities are accessible. Clearing all facilities revokes all record access. {readOnly ? "Client is view-only. Client Admin approval is controlled in Roles & Permissions. People profiles remain read-only." : "Managers view Time by default. Assignment management and timesheet approval are separate grants for each facility."}</p>
    <div className="max-h-60 space-y-3 overflow-y-auto">{options.availableFacilities.filter(f => f.clientId === value.clientId).map(f => {
      const selected = value.facilities.find(s => s.facilityId === f.id);
      return <div key={f.id} className="space-y-1 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(selected)} onChange={e => onChange({ ...value, facilities: e.target.checked ? [...value.facilities, { facilityId: f.id, canManageAssignments: false }] : value.facilities.filter(s => s.facilityId !== f.id) })} />{f.name}</label>
        {selected && !readOnly && <label className="ml-5 flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={selected.canManageAssignments} onChange={e => onChange({ ...value, facilities: value.facilities.map(s => s.facilityId === f.id ? { ...s, canManageAssignments: e.target.checked } : s) })} />Allow assigning and unassigning people</label>}
        {selected && !readOnly && <label className="ml-5 flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={selected.canApproveTimesheets ?? false} onChange={e => onChange({ ...value, facilities: value.facilities.map(s => s.facilityId === f.id ? { ...s, canApproveTimesheets: e.target.checked } : s) })} />Allow approving and returning timesheets</label>}
      </div>;
    })}</div>
  </fieldset>;
}
