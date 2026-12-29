import "server-only";
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireStaffApiSession, type StaffApiAuthContext } from "@/lib/auth/api-session";
import { resolveEffectiveAdminTenantId } from "@/lib/email-templates/resolve-effective-tenant";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { requireStaffingEdition } from "@/lib/tenant/smb-gating";
import {
  loadClientActorScope,
  loadClientPortalPermissions,
  resolveEffectiveClientPermissions,
  type ClientActorScope,
  type ClientPortalPermissions,
} from "./client-portal-permissions";
import type { FacilityWorkspace } from "./workspace-types";
import {
  evaluateWorkerEligibilityForShift,
  loadTenantSchedulingEligibilityData,
} from "@/lib/scheduling/eligibility-service";
import { easternDateString } from "@/lib/datetime/eastern";
import type { ShiftRepeatRule, ShiftStatus } from "@/lib/scheduling/employee-schedule";

export type ClientPortalContext = {
  auth: StaffApiAuthContext;
  sb: SupabaseClient;
  tenantId: string;
  clientId: string;
  clientName: string;
  workspace: FacilityWorkspace;
  scope: ClientActorScope;
  rawPermissions: ClientPortalPermissions;
  permissions: ClientPortalPermissions;
  actorName: string;
};

export type ClientDepartmentOption = {
  id: string;
  facilityId: string;
  name: string;
  positions: string[];
};

export type ClientShiftFlagSummary = {
  id: string;
  flagType: "late" | "noshow" | "early" | "rating" | "dnr";
  rating: number | null;
  doNotReturn: boolean;
  reason: string | null;
  note: string | null;
  createdAt: string;
  createdByName: string | null;
};

export type ClientScheduleShiftItem = {
  id: string;
  facility_id: string;
  facility_name: string;
  facility_address: string | null;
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
  bill_rate_per_hour: number | null;
  requested_by_client: boolean;
  cancelled_at: string | null;
  cancel_reason: string | null;
  late_cancel: boolean;
  client_approval_status: "pending" | "approved" | "declined" | null;
  proposed_at: string | null;
  auto_approve_at: string | null;
  credential_ok: boolean;
  missing_credentials: string[];
  expired_credentials: string[];
  qualification_ok: boolean;
  reliability_score: number | null;
  open_claims_count: number;
  offered_count: number;
  is_open_posted: boolean;
  attendance_flag: ClientShiftFlagSummary | null;
  client_rating: number | null;
};

export type ClientPendingApprovalItem = {
  shiftId: string;
  facilityId: string;
  facilityName: string;
  departmentId: string | null;
  departmentName: string | null;
  position: string;
  workDate: string;
  startTime: string;
  endTime: string;
  workerId: string;
  workerName: string;
  workerRole: string | null;
  proposedAt: string;
  autoApproveAt: string | null;
  credentialOk: boolean;
  missingCredentials: string[];
  expiredCredentials: string[];
  qualificationOk: boolean;
  reliabilityScore: number | null;
  billRatePerHour: number | null;
};

export type ClientNotificationItem = {
  id: string;
  kind: "assign" | "callout" | "filled" | "req";
  shiftId: string;
  title: string;
  sub: string;
  occurredAt: string;
};

function isMissingRelationOrColumn(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: string }).code;
  const message = String((error as { message?: string }).message ?? "");
  return code === "42P01" || code === "PGRST205" || code === "42703" || /does not exist|schema cache/i.test(message);
}

export async function resolveClientPortalContext(
  request: Request
): Promise<ClientPortalContext | NextResponse> {
  const auth = await requireStaffApiSession(request);
  if (auth instanceof NextResponse) return auth;
  if (!["client_portal","client_admin"].includes(auth.role) && !auth.godAdmin) {
    return NextResponse.json({ error: "Client portal access required" }, { status: 403 });
  }

  const sb = createServiceRoleClient();
  if (!sb) return NextResponse.json({ error: "Service unavailable" }, { status: 503 });

  const tenantId = await resolveEffectiveAdminTenantId(sb, auth);
  if (!tenantId) return NextResponse.json({ error: "No authorized tenant" }, { status: 403 });

  if(auth.role==="client_portal" && request.method!=="GET") return NextResponse.json({error:"Client accounts are view-only"},{status:403});
  if(auth.role==="client_admin") {
    const endpoint=new URL(request.url).pathname.split("/").pop();
    const resource=endpoint==="shifts"?"client_shifts":endpoint==="approvals"?"client_assignments":endpoint==="flags"?"client_attendance":"client_schedule";
    const grant=await sb.rpc("client_admin_feature_allowed",{p_actor:auth.userId,p_tenant:tenantId,p_resource:resource,p_action:request.method==="GET"?"view":"edit"});
    if(grant.error || grant.data!==true)return NextResponse.json({error:"Client feature disabled"},{status:403});
  }
  const editionDenied = await requireStaffingEdition(sb, tenantId);
  if (editionDenied) return editionDenied;

  const { data: rpcData, error: rpcError } = await sb.rpc("facility_workspace", {
    p_actor: auth.userId,
    p_tenant: tenantId,
    p_facility: null,
    p_action: "view",
    p_payload: {},
  });
  if (rpcError || !rpcData?.isClient || !rpcData?.client?.id) {
    return NextResponse.json({ error: "Client facility access denied" }, { status: 403 });
  }

  const workspace = rpcData as FacilityWorkspace;
  const clientId = workspace.client!.id;
  const clientName = workspace.client!.name;
  const [scope, rawPermissions, userRes] = await Promise.all([
    loadClientActorScope(sb, tenantId, auth.userId, clientId),
    loadClientPortalPermissions(sb, tenantId, clientId),
    sb.from("users").select("first_name,last_name").eq("id", auth.userId).maybeSingle(),
  ]);

  const actorName =
    [userRes.data?.first_name, userRes.data?.last_name].filter(Boolean).join(" ").trim() ||
    auth.email ||
    "Client User";

  return {
    auth,
    sb,
    tenantId,
    clientId,
    clientName,
    workspace,
    scope,
    rawPermissions,
    permissions: resolveEffectiveClientPermissions(rawPermissions, scope.portalRole),
    actorName,
  };
}

/**
 * Approves a shift's proposed worker on the client's behalf. Only "required" mode
 * holds the shift as unconfirmed while pending, so only then is it confirmed here.
 */
export async function markShiftsClientApproved(
  sb: SupabaseClient,
  tenantId: string,
  shiftIds: string[],
  mode: ClientPortalPermissions["approveAssignmentsMode"]
): Promise<void> {
  if (!shiftIds.length) return;
  const nowIso = new Date().toISOString();
  const { error: approvalError } = await sb
    .from("employee_schedule_shifts")
    .update({ client_approval_status: "approved" })
    .eq("tenant_id", tenantId)
    .in("id", shiftIds);
  if (approvalError) throw approvalError;

  if (mode === "optional") return;
  const { error: confirmError } = await sb
    .from("employee_schedule_shifts")
    .update({ status: "confirmed", confirmed_at: nowIso })
    .eq("tenant_id", tenantId)
    .eq("status", "unconfirmed")
    .in("id", shiftIds);
  if (confirmError) throw confirmError;
}

export async function promoteExpiredAutoApprovals(
  sb: SupabaseClient,
  tenantId: string,
  clientId: string,
  mode: ClientPortalPermissions["approveAssignmentsMode"]
): Promise<void> {
  const nowIso = new Date().toISOString();
  const { data: expired, error } = await sb
    .from("assignment_approvals")
    .select("id,shift_id")
    .eq("tenant_id", tenantId)
    .eq("client_id", clientId)
    .eq("status", "pending")
    .not("auto_approve_at", "is", null)
    .lte("auto_approve_at", nowIso);

  if (error) {
    if (isMissingRelationOrColumn(error)) return;
    throw error;
  }
  const rows = (expired ?? []) as Array<{ id: string; shift_id: string }>;
  if (!rows.length) return;

  const { error: updateError } = await sb
    .from("assignment_approvals")
    .update({ status: "auto_approved", decided_at: nowIso, decided_by_name: "Auto-approved" })
    .eq("tenant_id", tenantId)
    .in(
      "id",
      rows.map((r) => r.id)
    );
  if (updateError) throw updateError;

  await markShiftsClientApproved(
    sb,
    tenantId,
    rows.map((r) => r.shift_id),
    mode
  );
}

export async function loadClientDepartmentsForFacilities(
  sb: SupabaseClient,
  tenantId: string,
  facilityIds: string[],
  allowedDepartmentIds: string[]
): Promise<ClientDepartmentOption[]> {
  if (!facilityIds.length) return [];
  const { data, error } = await sb
    .from("facility_departments")
    .select("facility_id,department_id,positions,departments(id,name)")
    .eq("tenant_id", tenantId)
    .in("facility_id", facilityIds);

  if (!error && Array.isArray(data) && data.length > 0) {
    const out: ClientDepartmentOption[] = [];
    for (const row of data as Array<Record<string, unknown>>) {
      const deptId = String(row.department_id ?? "");
      if (!deptId) continue;
      if (allowedDepartmentIds.length > 0 && !allowedDepartmentIds.includes(deptId)) continue;
      const deptObj = Array.isArray(row.departments) ? row.departments[0] : row.departments;
      const name =
        deptObj && typeof deptObj === "object" && "name" in deptObj
          ? String((deptObj as { name?: string }).name ?? "Department")
          : "Department";
      const positions = Array.isArray(row.positions)
        ? (row.positions as unknown[]).filter((p): p is string => typeof p === "string" && p.trim().length > 0)
        : [];
      out.push({
        id: deptId,
        facilityId: String(row.facility_id ?? ""),
        name,
        positions,
      });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  // Fallback to tenant departments catalog if facility_departments is empty or missing.
  const deptQuery = sb.from("departments").select("id,name").eq("tenant_id", tenantId).order("name");
  const { data: allDepts } = await deptQuery;
  const rows = ((allDepts ?? []) as Array<{ id: string; name: string }>).filter(
    (d) => allowedDepartmentIds.length === 0 || allowedDepartmentIds.includes(d.id)
  );
  return facilityIds.flatMap((facilityId) =>
    rows.map((d) => ({ id: d.id, facilityId, name: d.name, positions: [] }))
  );
}

export async function loadClientScheduleBundle(input: {
  sb: SupabaseClient;
  tenantId: string;
  clientId: string;
  workspace: FacilityWorkspace;
  permissions: ClientPortalPermissions;
  allowedDepartmentIds: string[];
  start: string;
  end: string;
}): Promise<{
  shifts: ClientScheduleShiftItem[];
  departments: ClientDepartmentOption[];
  attendanceLogs: Array<{
    id: string;
    worker_id: string;
    facility_id: string | null;
    attendance_date: string;
    status: "clocked_in" | "clocked_out";
    clock_in_at: string;
    clock_out_at: string | null;
  }>;
  pendingApprovalsCount: number;
  notifications: ClientNotificationItem[];
}> {
  const { sb, tenantId, clientId, workspace, permissions, allowedDepartmentIds, start, end } = input;
  const facilityIds = workspace.facilities.map((f) => f.id);
  if (!facilityIds.length) {
    return { shifts: [], departments: [], attendanceLogs: [], pendingApprovalsCount: 0, notifications: [] };
  }

  await promoteExpiredAutoApprovals(sb, tenantId, clientId, permissions.approveAssignmentsMode);

  const extendedCols = [
    "id,worker_id,work_date,start_time,end_time,title,facility_id,department_id,notes,status,confirmed_at,callout_at,callout_reason,tags,unpaid_break_minutes,repeat_rule",
    permissions.showBillRates ? "bill_rate_per_hour" : null,
    "requested_by_client,cancelled_at,cancel_reason,late_cancel,client_approval_status",
  ]
    .filter(Boolean)
    .join(",");

  const baseCols =
    "id,worker_id,work_date,start_time,end_time,title,facility_id,department_id,notes,status,confirmed_at,callout_at,callout_reason,tags,unpaid_break_minutes,repeat_rule";

  let shiftRows: Array<Record<string, unknown>> = [];
  const firstRes = await sb
    .from("employee_schedule_shifts")
    .select(extendedCols)
    .eq("tenant_id", tenantId)
    .or("is_published.eq.true,requested_by_client.eq.true")
    .in("facility_id", facilityIds)
    .gte("work_date", start)
    .lte("work_date", end)
    .order("work_date", { ascending: true })
    .order("start_time", { ascending: true })
    .limit(500);

  if (firstRes.error) {
    if (!isMissingRelationOrColumn(firstRes.error)) throw firstRes.error;
    const fallbackRes = await sb
      .from("employee_schedule_shifts")
      .select(baseCols)
      .eq("tenant_id", tenantId)
      .eq("is_published", true)
      .in("facility_id", facilityIds)
      .gte("work_date", start)
      .lte("work_date", end)
      .order("work_date", { ascending: true })
      .order("start_time", { ascending: true })
      .limit(500);
    if (fallbackRes.error) throw fallbackRes.error;
    shiftRows = (fallbackRes.data ?? []) as unknown as Array<Record<string, unknown>>;
  } else {
    shiftRows = (firstRes.data ?? []) as unknown as Array<Record<string, unknown>>;
  }

  if (allowedDepartmentIds.length > 0) {
    shiftRows = shiftRows.filter((row) => {
      const deptId = typeof row.department_id === "string" ? row.department_id : "";
      return !deptId || allowedDepartmentIds.includes(deptId);
    });
  }

  const facilityMap = new Map(workspace.facilities.map((f) => [f.id, f]));
  const shiftIds = shiftRows.map((r) => String(r.id));
  const workerIds = [
    ...new Set(
      shiftRows.map((r) => (typeof r.worker_id === "string" ? r.worker_id : "")).filter(Boolean)
    ),
  ];

  const [departments, workersRes, approvalsRes, flagsRes, openShiftsRes, claimsRes, offersRes, attendanceRes, eligibilityData] =
    await Promise.all([
      loadClientDepartmentsForFacilities(sb, tenantId, facilityIds, allowedDepartmentIds),
      workerIds.length
        ? sb
            .from("workers")
            .select("id,first_name,last_name,job_role,primary_position,reliability_score")
            .eq("tenant_id", tenantId)
            .in("id", workerIds)
        : Promise.resolve({ data: [], error: null }),
      shiftIds.length
        ? sb
            .from("assignment_approvals")
            .select("shift_id,worker_id,status,proposed_at,auto_approve_at")
            .eq("tenant_id", tenantId)
            .in("shift_id", shiftIds)
        : Promise.resolve({ data: [], error: null }),
      shiftIds.length
        ? sb
            .from("client_shift_flag")
            .select("id,shift_id,flag_type,rating,do_not_return,reason,note,created_at,created_by_name")
            .eq("tenant_id", tenantId)
            .in("shift_id", shiftIds)
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [], error: null }),
      shiftIds.length
        ? sb
            .from("schedule_open_shifts")
            .select("shift_id,state")
            .eq("tenant_id", tenantId)
            .in("shift_id", shiftIds)
        : Promise.resolve({ data: [], error: null }),
      shiftIds.length
        ? sb
            .from("schedule_shift_claims")
            .select("shift_id,status")
            .eq("tenant_id", tenantId)
            .eq("status", "pending")
            .in("shift_id", shiftIds)
        : Promise.resolve({ data: [], error: null }),
      shiftIds.length
        ? sb
            .from("schedule_shift_offers")
            .select("shift_id,status")
            .eq("tenant_id", tenantId)
            .eq("status", "sent")
            .in("shift_id", shiftIds)
        : Promise.resolve({ data: [], error: null }),
      sb
        .from("applicant_attendance_logs")
        .select("id,worker_id,facility_id,attendance_date,status,clock_in_at,clock_out_at")
        .eq("tenant_id", tenantId)
        .in("facility_id", facilityIds)
        .eq("attendance_date", easternDateString(new Date()))
        .order("clock_in_at", { ascending: false })
        .limit(200),
      permissions.workerDetailsLevel === "creds" && workerIds.length > 0
        ? loadTenantSchedulingEligibilityData(sb, tenantId).catch(() => null)
        : Promise.resolve(null),
    ]);

  const deptNameById = new Map(departments.map((d) => [d.id, d.name]));
  const missingDeptIds = [
    ...new Set(
      shiftRows
        .map((r) => (typeof r.department_id === "string" ? r.department_id : ""))
        .filter((id) => id && !deptNameById.has(id))
    ),
  ];
  if (missingDeptIds.length > 0) {
    const { data: extraDepts } = await sb
      .from("departments")
      .select("id,name")
      .eq("tenant_id", tenantId)
      .in("id", missingDeptIds);
    for (const d of (extraDepts ?? []) as Array<{ id: string; name: string | null }>) {
      if (d.name) deptNameById.set(d.id, d.name);
    }
  }

  const workerMap = new Map<
    string,
    { name: string; role: string | null; reliability: number | null }
  >();
  for (const w of ((workersRes.data ?? []) as Array<Record<string, unknown>>)) {
    const id = String(w.id ?? "");
    if (!id) continue;
    workerMap.set(id, {
      name: [w.first_name, w.last_name].filter(Boolean).join(" ").trim() || "Assigned worker",
      role: typeof w.primary_position === "string" ? w.primary_position : typeof w.job_role === "string" ? w.job_role : null,
      reliability: typeof w.reliability_score === "number" ? w.reliability_score : null,
    });
  }

  const approvalByShiftWorker = new Map<
    string,
    { status: "pending" | "approved" | "declined"; proposedAt: string | null; autoApproveAt: string | null }
  >();
  if (!approvalsRes.error && Array.isArray(approvalsRes.data)) {
    for (const row of approvalsRes.data as Array<Record<string, unknown>>) {
      const key = `${String(row.shift_id ?? "")}:${String(row.worker_id ?? "")}`;
      const st = String(row.status ?? "");
      approvalByShiftWorker.set(key, {
        status: st === "pending" ? "pending" : st === "declined" ? "declined" : "approved",
        proposedAt: typeof row.proposed_at === "string" ? row.proposed_at : null,
        autoApproveAt: typeof row.auto_approve_at === "string" ? row.auto_approve_at : null,
      });
    }
  }

  const attFlagByShift = new Map<string, ClientShiftFlagSummary>();
  const ratingByShift = new Map<string, number>();
  if (!flagsRes.error && Array.isArray(flagsRes.data)) {
    for (const row of flagsRes.data as Array<Record<string, unknown>>) {
      const sid = String(row.shift_id ?? "");
      const ftype = String(row.flag_type ?? "") as ClientShiftFlagSummary["flagType"];
      if ((ftype === "late" || ftype === "noshow" || ftype === "early") && !attFlagByShift.has(sid)) {
        attFlagByShift.set(sid, {
          id: String(row.id),
          flagType: ftype,
          rating: null,
          doNotReturn: Boolean(row.do_not_return),
          reason: typeof row.reason === "string" ? row.reason : null,
          note: typeof row.note === "string" ? row.note : null,
          createdAt: String(row.created_at ?? ""),
          createdByName: typeof row.created_by_name === "string" ? row.created_by_name : null,
        });
      }
      if (ftype === "rating" && typeof row.rating === "number" && !ratingByShift.has(sid)) {
        ratingByShift.set(sid, row.rating);
      }
    }
  }

  const openPostedSet = new Set<string>();
  if (!openShiftsRes.error && Array.isArray(openShiftsRes.data)) {
    for (const row of openShiftsRes.data as Array<{ shift_id: string; state: string }>) {
      if (row.state !== "draft" && row.state !== "expired") openPostedSet.add(row.shift_id);
    }
  }

  const claimsCountMap = new Map<string, number>();
  if (!claimsRes.error && Array.isArray(claimsRes.data)) {
    for (const row of claimsRes.data as Array<{ shift_id: string }>) {
      claimsCountMap.set(row.shift_id, (claimsCountMap.get(row.shift_id) ?? 0) + 1);
    }
  }

  const offersCountMap = new Map<string, number>();
  if (!offersRes.error && Array.isArray(offersRes.data)) {
    for (const row of offersRes.data as Array<{ shift_id: string }>) {
      offersCountMap.set(row.shift_id, (offersCountMap.get(row.shift_id) ?? 0) + 1);
    }
  }

  const shifts: ClientScheduleShiftItem[] = shiftRows.map((row) => {
    const id = String(row.id);
    const facilityId = String(row.facility_id ?? "");
    const facility = facilityMap.get(facilityId);
    const deptId = typeof row.department_id === "string" && row.department_id ? row.department_id : null;
    const workerId = typeof row.worker_id === "string" && row.worker_id ? row.worker_id : null;
    const worker = workerId ? workerMap.get(workerId) : undefined;
    const approval = workerId ? approvalByShiftWorker.get(`${id}:${workerId}`) : undefined;
    const rawCapp =
      typeof row.client_approval_status === "string"
        ? (row.client_approval_status as "pending" | "approved" | "declined")
        : approval?.status ?? null;
    const effectiveCapp =
      permissions.approveAssignmentsMode === "off"
        ? null
        : rawCapp === "pending" && workerId
          ? "pending"
          : rawCapp;

    const title = String(row.title ?? "Shift");
    let credentialOk = true;
    let missingCredentials: string[] = [];
    let expiredCredentials: string[] = [];
    let qualificationOk = true;

    if (workerId && eligibilityData && permissions.workerDetailsLevel === "creds") {
      const ev = evaluateWorkerEligibilityForShift({
        employee: {
          id: workerId,
          qualifications: eligibilityData.qualificationsByWorkerId.get(workerId),
          credentials: eligibilityData.credentialsByWorkerId.get(workerId),
        },
        shift: { title, facilityId },
        isSmb: false,
        facilityClientId: clientId,
        requiredCredentials: eligibilityData.requiredCredentials,
        configuredTargetHasClearances: eligibilityData.qualifications.some(
          (q) => q.clientId === clientId && q.status === "cleared"
        ),
      });
      credentialOk = ev.credentialOk;
      missingCredentials = ev.missingCredentials;
      expiredCredentials = ev.expiredCredentials;
      qualificationOk = ev.qualificationOk;
    }

    const rawBillRate =
      permissions.showBillRates && row.bill_rate_per_hour != null
        ? Number(row.bill_rate_per_hour)
        : null;

    return {
      id,
      facility_id: facilityId,
      facility_name: facility?.name || "Assigned facility",
      facility_address: facility?.address ?? null,
      department_id: deptId,
      department_name: deptId ? (deptNameById.get(deptId) ?? null) : null,
      worker_id: workerId,
      worker_name: workerId ? (worker?.name ?? "Assigned worker") : null,
      worker_role: workerId ? (worker?.role ?? null) : null,
      work_date: String(row.work_date).slice(0, 10),
      start_time: String(row.start_time ?? "08:00"),
      end_time: String(row.end_time ?? "17:00"),
      title,
      notes: typeof row.notes === "string" ? row.notes : null,
      status: (typeof row.status === "string" ? row.status : workerId ? "confirmed" : "open") as ShiftStatus,
      confirmed_at: typeof row.confirmed_at === "string" ? row.confirmed_at : null,
      callout_at: typeof row.callout_at === "string" ? row.callout_at : null,
      callout_reason: typeof row.callout_reason === "string" ? row.callout_reason : null,
      tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
      unpaid_break_minutes: typeof row.unpaid_break_minutes === "number" ? row.unpaid_break_minutes : 0,
      repeat_rule: (typeof row.repeat_rule === "string" ? row.repeat_rule : null) as ShiftRepeatRule | null,
      bill_rate_per_hour: Number.isFinite(rawBillRate) ? rawBillRate : null,
      requested_by_client: Boolean(row.requested_by_client),
      cancelled_at: typeof row.cancelled_at === "string" ? row.cancelled_at : null,
      cancel_reason: typeof row.cancel_reason === "string" ? row.cancel_reason : null,
      late_cancel: Boolean(row.late_cancel),
      client_approval_status: effectiveCapp,
      proposed_at: approval?.proposedAt ?? null,
      auto_approve_at: approval?.autoApproveAt ?? null,
      credential_ok: credentialOk,
      missing_credentials: missingCredentials,
      expired_credentials: expiredCredentials,
      qualification_ok: qualificationOk,
      reliability_score: permissions.workerDetailsLevel === "creds" ? (worker?.reliability ?? null) : null,
      open_claims_count: claimsCountMap.get(id) ?? 0,
      offered_count: offersCountMap.get(id) ?? 0,
      is_open_posted: openPostedSet.has(id),
      attendance_flag: attFlagByShift.get(id) ?? null,
      client_rating: ratingByShift.get(id) ?? null,
    };
  });

  // Count pending approvals across today + next 14 days so the header pill stays accurate.
  let pendingApprovalsCount = shifts.filter(
    (s) => !s.cancelled_at && s.client_approval_status === "pending" && Boolean(s.worker_id)
  ).length;
  if (permissions.approveAssignmentsMode !== "off") {
    const todayStr = easternDateString(new Date());
    let countQuery = sb
      .from("employee_schedule_shifts")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .in("facility_id", facilityIds)
      .eq("client_approval_status", "pending")
      .not("worker_id", "is", null)
      .is("cancelled_at", null)
      .gte("work_date", todayStr);
    if (allowedDepartmentIds.length > 0) {
      countQuery = countQuery.or(
        `department_id.is.null,department_id.in.(${allowedDepartmentIds.join(",")})`
      );
    }
    const { count } = await countQuery;
    if (typeof count === "number") pendingApprovalsCount = count;
  } else {
    pendingApprovalsCount = 0;
  }

  const notifications: ClientNotificationItem[] = [];
  for (const s of shifts) {
    if (s.cancelled_at) continue;
    if (s.client_approval_status === "pending" && s.worker_name) {
      notifications.push({
        id: `assign-${s.id}`,
        kind: "assign",
        shiftId: s.id,
        title: `${s.worker_name} proposed for ${s.title}`,
        sub: `${s.facility_name} · ${s.work_date} · approve or decline`,
        occurredAt: s.proposed_at || `${s.work_date}T00:00:00Z`,
      });
    } else if (s.status === "callout") {
      notifications.push({
        id: `callout-${s.id}`,
        kind: "callout",
        shiftId: s.id,
        title: `Call-out: ${s.title} · ${s.work_date}`,
        sub: `${s.facility_name} · staffing team is finding a replacement`,
        occurredAt: s.callout_at || `${s.work_date}T00:00:00Z`,
      });
    } else if (s.requested_by_client && !s.worker_id) {
      notifications.push({
        id: `req-${s.id}`,
        kind: "req",
        shiftId: s.id,
        title: `Shift requested: ${s.title} · ${s.work_date}`,
        sub: `${s.facility_name} · agency is filling`,
        occurredAt: `${s.work_date}T00:00:00Z`,
      });
    }
  }

  return {
    shifts,
    departments,
    attendanceLogs: (!attendanceRes.error && Array.isArray(attendanceRes.data)
      ? attendanceRes.data
      : []) as Array<{
      id: string;
      worker_id: string;
      facility_id: string | null;
      attendance_date: string;
      status: "clocked_in" | "clocked_out";
      clock_in_at: string;
      clock_out_at: string | null;
    }>,
    pendingApprovalsCount,
    notifications: notifications.slice(0, 25),
  };
}
