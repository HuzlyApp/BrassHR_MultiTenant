import type { SupabaseClient } from "@supabase/supabase-js";
import type { FacilityWorkspace } from "./workspace-types";
import type { ClientPortalView } from "./client-portal-nav";
import { loadClientCommercialData, type ClientCommercialData } from "./client-commercial-data";

export type ClientTimesheetEntry = {
  id: string; facility_id: string; worker_id: string; work_date: string;
  regular_minutes: number; overtime_minutes: number; break_minutes: number;
};
export type ClientPortalData = FacilityWorkspace & {
  commercial?: ClientCommercialData;
  timesheetEntries?: ClientTimesheetEntry[];
  portalUser?: { id: string; first_name: string | null; last_name: string | null } | null;
};

/** Called only after the workspace RPC validates the actor and returns their facilities. */
export async function loadClientPortalData(sb: SupabaseClient, tenantId: string, actorId: string, workspace: FacilityWorkspace, view: ClientPortalView): Promise<ClientPortalData> {
  const ids = workspace.facilities.map(f => f.id);
  if (view === "users-roles") {
    const user = await sb.from("users").select("id,first_name,last_name").eq("tenant_id", tenantId).eq("id", actorId).maybeSingle();
    if (user.error) throw user.error;
    return { ...workspace, portalUser: user.data };
  }
  if (!ids.length) return { ...workspace, commercial: {staffRequests:[],invoices:[],budgets:[]}, timesheetEntries: [], activity: [] };
  if (view === "staff-requests" || view === "invoices" || view === "reports") {
    workspace = { ...workspace, commercial: await loadClientCommercialData(sb, tenantId, workspace, view) } as ClientPortalData;
  }
  if (view === "audit-log") {
    const events = await sb.from("facility_access_events").select("id,facility_id,occurred_at,action")
      .eq("tenant_id", tenantId).in("facility_id", ids).order("occurred_at", { ascending: false }).limit(200);
    if (events.error) throw events.error;
    return { ...workspace, activity: events.data ?? [] };
  }
  if (view === "timesheets" || view === "reports") {
    const workerIds = [...new Set(workspace.people.filter(p => p.kind === "worker").map(p => p.person_id))];
    if (!workerIds.length) return { ...workspace, timesheetEntries: [] };
    // Daily entries preserve facility isolation; weekly totals can include other clients' time.
    const entries = await sb.from("employee_timesheet_entries")
      .select("id,facility_id,worker_id,work_date,regular_minutes,overtime_minutes,break_minutes")
      .eq("tenant_id", tenantId).in("facility_id", ids).in("worker_id", workerIds)
      .order("work_date", { ascending: false }).limit(200);
    if (entries.error) throw entries.error;
    const assignments = new Set(workspace.people.filter(p => p.kind === "worker").map(p => `${p.facility_id}:${p.person_id}`));
    return { ...workspace, timesheetEntries: (entries.data ?? []).filter(e => assignments.has(`${e.facility_id}:${e.worker_id}`)) };
  }
  return workspace;
}
