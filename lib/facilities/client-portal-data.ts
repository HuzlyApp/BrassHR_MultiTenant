import type { SupabaseClient } from "@supabase/supabase-js";
import type { FacilityWorkspace } from "./workspace-types";
import type { ClientPortalView } from "./client-portal-nav";
import { loadClientCommercialData, type ClientCommercialData } from "./client-commercial-data";
import { addEasternDays, easternDateString, startOfEasternWeek } from "@/lib/datetime/eastern";
import type { ShiftRepeatRule, ShiftStatus } from "@/lib/scheduling/employee-schedule";

import type {
  ClientDepartmentOption,
  ClientNotificationItem,
  ClientScheduleShiftItem,
} from "./client-portal-scheduling";
import type { ClientPortalPermissions, ClientPortalSubRole } from "./client-portal-permissions";

import type { ClientStaffingRequest } from "./staff-request-contract";

export type ClientTimesheetEntry = {
  id: string; facility_id: string; worker_id: string; work_date: string;
  regular_minutes: number; overtime_minutes: number; break_minutes: number;
};

export type ClientScheduleShift = {
  id: string;
  facility_id: string;
  facility_name: string;
  facility_address?: string | null;
  department_id: string | null;
  department_name: string | null;
  worker_id: string | null;
  worker_name: string | null;
  worker_role: string | null;
  work_date: string;
  start_time: string;
  end_time: string;
  title: string;
  notes: string | null;
  status: ShiftStatus;
  confirmed_at: string | null;
  callout_at: string | null;
  callout_reason: string | null;
  tags: string[];
  unpaid_break_minutes: number;
  repeat_rule: ShiftRepeatRule | null;
  bill_rate_per_hour?: number | null;
  requested_by_client?: boolean;
  cancelled_at?: string | null;
  cancel_reason?: string | null;
  late_cancel?: boolean;
  client_approval_status?: "pending" | "approved" | "declined" | null;
  proposed_at?: string | null;
  auto_approve_at?: string | null;
  credential_ok?: boolean;
  missing_credentials?: string[];
  expired_credentials?: string[];
  qualification_ok?: boolean;
  reliability_score?: number | null;
  open_claims_count?: number;
  offered_count?: number;
  is_open_posted?: boolean;
  attendance_flag?: ClientScheduleShiftItem["attendance_flag"];
  client_rating?: number | null;
};

export type ClientAttendanceLog = {
  id: string;
  worker_id: string;
  facility_id: string | null;
  attendance_date: string;
  status: "clocked_in" | "clocked_out";
  clock_in_at: string;
  clock_out_at: string | null;
};

export type ClientPortalData = FacilityWorkspace & {
  staffingRequests?: ClientStaffingRequest[];
  staffingPermissions?: { canEdit: boolean; canDelete: boolean };
  commercial?: ClientCommercialData;
  timesheetEntries?: ClientTimesheetEntry[];
  scheduleShifts?: ClientScheduleShift[];
  attendanceLogs?: ClientAttendanceLog[];
  portalUser?: { id: string; first_name: string | null; last_name: string | null } | null;
  portalRole?: ClientPortalSubRole;
  allowedDepartmentIds?: string[];
  clientPermissions?: ClientPortalPermissions;
  departments?: ClientDepartmentOption[];
  pendingApprovalsCount?: number;
  notifications?: ClientNotificationItem[];
};

export type ClientScheduleRange = { start: string; end: string };

export function currentClientScheduleRange(now = new Date()): ClientScheduleRange {
  const start = startOfEasternWeek(now);
  return {
    start: easternDateString(start),
    end: easternDateString(addEasternDays(start, 6)),
  };
}

const CLIENT_SHIFT_EXTENDED_COLUMNS =
  "id,worker_id,work_date,start_time,end_time,title,facility_id,department_id,notes,status,confirmed_at,callout_at,callout_reason,tags,unpaid_break_minutes,repeat_rule";
const CLIENT_SHIFT_BASE_COLUMNS =
  "id,worker_id,work_date,start_time,end_time,title,facility_id,department_id,notes";

function isMissingColumnError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  return (error as { code?: string }).code === "42703";
}

/** Called only after the workspace RPC validates the actor and returns their facilities. */
export async function loadClientPortalData(sb: SupabaseClient, tenantId: string, actorId: string, workspace: FacilityWorkspace, view: ClientPortalView, range?: ClientScheduleRange, capabilities?: ReadonlySet<string>): Promise<ClientPortalData> {
  const can = (key: string) => !capabilities || capabilities.has(`client_${key}`);
  workspace = { ...workspace, ...(capabilities ? {clientCapabilities:[...capabilities]} : {}),
    people: can("people") ? workspace.people : [], managers: can("users") ? workspace.managers : [] };
  const ids = workspace.facilities.map(f => f.id);
  if (view === "staff-requests" || view === "people") {
    const result = await sb.rpc("client_staffing_portal", {
      p_actor: actorId, p_tenant: tenantId,
      p_action: view === "staff-requests" ? "list" : "people",
      p_payload: view === "people" ? { view: "all" } : {},
    });
    if (result.error) throw result.error;
    // Return only data authorized in this transaction; an earlier workspace/roster can be stale after revocation.
    return { facilities: result.data.facilities, client: result.data.client,
      isManager: true, isClient: true, managers: [], activity: [], ...(capabilities ? {clientCapabilities:[...capabilities]} : {}),
      people: result.data.people ?? [], staffingRequests: result.data.requests ?? [],
      staffingPermissions: { canEdit: result.data.canEdit === true, canDelete: result.data.canDelete === true } };
  }
  if (view === "users-roles") {
    const user = await sb.from("users").select("id,first_name,last_name").eq("tenant_id", tenantId).eq("id", actorId).maybeSingle();
    if (user.error) throw user.error;
    return { ...workspace, portalUser: user.data };
  }
  if (!ids.length) return { ...workspace, commercial: {staffRequests:[],invoices:[],budgets:[]}, timesheetEntries: [], scheduleShifts: [], attendanceLogs: [], activity: [] };
  if (view === "schedule") {
    const scheduleRange = range ?? currentClientScheduleRange();
    const firstQuery = await sb
      .from("employee_schedule_shifts")
      .select(CLIENT_SHIFT_EXTENDED_COLUMNS)
      .eq("tenant_id", tenantId)
      .eq("is_published", true)
      .in("facility_id", ids)
      .gte("work_date", scheduleRange.start)
      .lte("work_date", scheduleRange.end)
      .order("work_date", { ascending: true })
      .order("start_time", { ascending: true })
      .limit(400);

    let shiftRows = (firstQuery.data ?? []) as Array<Record<string, unknown>>;
    if (firstQuery.error) {
      if (!isMissingColumnError(firstQuery.error)) throw firstQuery.error;
      const fallbackQuery = await sb
        .from("employee_schedule_shifts")
        .select(CLIENT_SHIFT_BASE_COLUMNS)
        .eq("tenant_id", tenantId)
        .in("facility_id", ids)
        .gte("work_date", scheduleRange.start)
        .lte("work_date", scheduleRange.end)
        .order("work_date", { ascending: true })
        .order("start_time", { ascending: true })
        .limit(400);
      if (fallbackQuery.error) throw fallbackQuery.error;
      shiftRows = (fallbackQuery.data ?? []) as Array<Record<string, unknown>>;
    }

    const facilityNameById = new Map(workspace.facilities.map((f) => [f.id, f.name]));
    const personByWorkerId = new Map<string, { name: string; role: string | null }>();
    for (const p of workspace.people) {
      if (p.kind === "worker") {
        personByWorkerId.set(p.person_id, {
          name: [p.first_name, p.last_name].filter(Boolean).join(" ") || "Assigned worker",
          role: p.job_role ?? null,
        });
      }
    }

    const workerIds = [...new Set(shiftRows.map((r) => (typeof r.worker_id === "string" ? r.worker_id : "")).filter(Boolean))];
    const missingWorkerIds = workerIds.filter((id) => !personByWorkerId.has(id));
    if (missingWorkerIds.length > 0) {
      const workersRes = await sb
        .from("workers")
        .select("id,first_name,last_name,job_role")
        .eq("tenant_id", tenantId)
        .in("id", missingWorkerIds);
      if (!workersRes.error && Array.isArray(workersRes.data)) {
        for (const w of workersRes.data as Array<{ id: string; first_name: string | null; last_name: string | null; job_role: string | null }>) {
          personByWorkerId.set(w.id, {
            name: [w.first_name, w.last_name].filter(Boolean).join(" ") || "Assigned worker",
            role: w.job_role ?? null,
          });
        }
      }
    }

    const departmentIds = [...new Set(shiftRows.map((r) => (typeof r.department_id === "string" ? r.department_id : "")).filter(Boolean))];
    const deptNameById = new Map<string, string>();
    if (departmentIds.length > 0) {
      const deptRes = await sb
        .from("departments")
        .select("id,name")
        .eq("tenant_id", tenantId)
        .in("id", departmentIds);
      if (!deptRes.error && Array.isArray(deptRes.data)) {
        for (const d of deptRes.data as Array<{ id: string; name: string | null }>) {
          if (d.name) deptNameById.set(d.id, d.name);
        }
      }
    }

    const todayKey = easternDateString(new Date());
    const attendanceRes = await sb
      .from("applicant_attendance_logs")
      .select("id,worker_id,facility_id,attendance_date,status,clock_in_at,clock_out_at")
      .eq("tenant_id", tenantId)
      .in("facility_id", ids)
      .eq("attendance_date", todayKey)
      .order("clock_in_at", { ascending: false })
      .limit(200);
    const attendanceLogs: ClientAttendanceLog[] =
      !attendanceRes.error && Array.isArray(attendanceRes.data)
        ? (attendanceRes.data as ClientAttendanceLog[])
        : [];

    const scheduleShifts: ClientScheduleShift[] = shiftRows.map((row) => {
      const workerId = typeof row.worker_id === "string" && row.worker_id ? row.worker_id : null;
      const facilityId = typeof row.facility_id === "string" ? row.facility_id : "";
      const deptId = typeof row.department_id === "string" && row.department_id ? row.department_id : null;
      const workerInfo = workerId ? personByWorkerId.get(workerId) : undefined;
      const rawStatus = typeof row.status === "string" ? (row.status as ShiftStatus) : null;
      const status: ShiftStatus = rawStatus ?? (workerId ? "confirmed" : "open");
      return {
        id: String(row.id),
        facility_id: facilityId,
        facility_name: facilityNameById.get(facilityId) || "Assigned facility",
        department_id: deptId,
        department_name: deptId ? (deptNameById.get(deptId) ?? null) : null,
        worker_id: workerId,
        worker_name: workerId ? (workerInfo?.name ?? "Assigned worker") : null,
        worker_role: workerId ? (workerInfo?.role ?? null) : null,
        work_date: String(row.work_date).slice(0, 10),
        start_time: String(row.start_time ?? "08:00"),
        end_time: String(row.end_time ?? "17:00"),
        title: String(row.title ?? "Shift"),
        notes: typeof row.notes === "string" ? row.notes : null,
        status,
        confirmed_at: typeof row.confirmed_at === "string" ? row.confirmed_at : null,
        callout_at: typeof row.callout_at === "string" ? row.callout_at : null,
        callout_reason: typeof row.callout_reason === "string" ? row.callout_reason : null,
        tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
        unpaid_break_minutes: typeof row.unpaid_break_minutes === "number" ? row.unpaid_break_minutes : 0,
        repeat_rule: (typeof row.repeat_rule === "string" ? row.repeat_rule : null) as ShiftRepeatRule | null,
      };
    });

    return { ...workspace, scheduleShifts, attendanceLogs };
  }
  if (view === "invoices" || view === "reports") {
    workspace = { ...workspace, commercial: can("spend") ? await loadClientCommercialData(sb, tenantId, workspace, view) : {staffRequests:[],invoices:[],budgets:[]} } as ClientPortalData;
  }
  if (view === "audit-log") {
    const events = await sb.from("facility_access_events").select("id,facility_id,occurred_at,action")
      .eq("tenant_id", tenantId).in("facility_id", ids).order("occurred_at", { ascending: false }).limit(200);
    if (events.error) throw events.error;
    return { ...workspace, activity: events.data ?? [] };
  }
  if (view === "timesheets" || (view === "reports" && can("timesheets"))) {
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
