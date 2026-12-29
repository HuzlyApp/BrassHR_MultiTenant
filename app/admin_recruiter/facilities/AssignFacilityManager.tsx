"use client";

import { useState } from "react";
import { useModulePermission } from "@/lib/admin/hooks/use-staff-module-access";
import type { StaffDirectoryRow } from "@/lib/admin/staff-directory-types";
import type { FacilityAccess, WorkspaceFacility } from "@/lib/facilities/workspace-types";

const button = "rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm disabled:opacity-50";

export default function AssignFacilityManager({ facility, assignedUserIds, onAssigned, portalRole = "facility_manager" }: {
  portalRole?: "facility_manager" | "client_portal";
  facility: WorkspaceFacility; assignedUserIds: string[]; onAssigned: () => Promise<unknown>;
}) {
  const label = portalRole === "client_portal" ? "Client" : "Facility Manager";
  const { canEdit } = useModulePermission("settings_company");
  const [open, setOpen] = useState(false);
  const [users, setUsers] = useState<StaffDirectoryRow[]>([]);
  const [userId, setUserId] = useState("");
  const [canManageAssignments, setCanManageAssignments] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function start() {
    setOpen(true); setBusy(true); setError(""); setUserId(""); setCanManageAssignments(false);
    try {
      const response = await fetch("/api/admin/users", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not load Facility Managers");
      const eligible = (payload.users as StaffDirectoryRow[]).filter(u => u.userId && (portalRole === "client_portal" ? ["client_portal","client_admin"].includes(u.role) : u.role === portalRole) && ["active", "pending"].includes(u.status));
      setUsers([...new Map(eligible.map(u => [u.userId, u])).values()]);
    } catch (e) { setUsers([]); setError(e instanceof Error ? e.message : "Could not load Facility Managers"); }
    finally { setBusy(false); }
  }

  async function assign(event: React.FormEvent) {
    event.preventDefault();
    if (!userId || busy || !canEdit) return;
    setBusy(true); setError("");
    try {
      const endpoint = `/api/admin/users/${encodeURIComponent(userId)}/facility-access`;
      // Read current grants immediately before saving so other facilities are retained.
      const currentResponse = await fetch(endpoint, { cache: "no-store" });
      const current = await currentResponse.json() as FacilityAccess & { error?: string };
      if (!currentResponse.ok) throw new Error(current.error || "Could not load manager access");
      if (current.clientId && current.clientId !== facility.client_id) {
        throw new Error("This account belongs to another client. Change their client access in User Management first.");
      }
      if (!current.availableFacilities.some(f => f.id === facility.id && f.clientId === facility.client_id)) {
        throw new Error("This facility is no longer available. Refresh the facility list.");
      }
      if (current.facilities.some(f => f.facilityId === facility.id)) {
        throw new Error("This account is already assigned to this facility. Refresh to see their access.");
      }
      const response = await fetch(endpoint, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId: facility.client_id, facilities: [...current.facilities, { facilityId: facility.id, canManageAssignments: portalRole === "client_portal" ? false : canManageAssignments }] }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not assign Facility Manager");
      await onAssigned(); setOpen(false); setUserId("");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not assign Facility Manager"); }
    finally { setBusy(false); }
  }

  if (!canEdit) return null;
  const available = users.filter(u => !assignedUserIds.includes(u.userId!));
  return <div className="space-y-3">
    {!open ? <button type="button" className={`${button} bg-[var(--brand-primary)] font-semibold text-white`} onClick={() => void start()}>Assign {label}</button> :
      <form onSubmit={assign} className="space-y-3 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-4" aria-label={`Assign ${label}`}>
        <p className="text-sm font-semibold text-[#111827]">Assign a {label} to {facility.name}</p>
        <label className="block text-sm">{label}
          <select required className="mt-1 block w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 sm:max-w-lg" value={userId} disabled={busy} onChange={e => { setUserId(e.target.value); setError(""); }}>
            <option value="">{busy ? "Loading…" : `Select a ${label}`}</option>
            {available.map(u => <option key={u.userId} value={u.userId!}>{u.name || u.email} · {u.email}</option>)}
          </select>
        </label>
        {!busy && available.length === 0 && !error && <p className="text-sm text-[#6B7280]">No unassigned {label} accounts are available. Create or invite one in User Management.</p>}
        {portalRole !== "client_portal" && <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={canManageAssignments} disabled={busy} onChange={e => setCanManageAssignments(e.target.checked)} />Allow assigning and unassigning people at this facility</label>}
        <p className="text-xs text-[#64748B]">Read-only access is the default. Existing assignments to other facilities are retained.</p>
        <div className="flex gap-2">
          <button type="submit" disabled={!userId || busy} className={`${button} bg-[var(--brand-primary)] font-semibold text-white`}>{busy ? "Please wait…" : "Confirm assignment"}</button>
          <button type="button" disabled={busy} className={`${button} bg-white`} onClick={() => { setOpen(false); setError(""); }}>Cancel</button>
        </div>
      </form>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </div>;
}
