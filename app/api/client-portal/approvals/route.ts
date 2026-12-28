import { NextResponse } from "next/server";
import { z } from "zod";
import { easternDateString } from "@/lib/datetime/eastern";
import { canClientPerform } from "@/lib/facilities/client-portal-permissions";
import {
  loadClientScheduleBundle,
  markShiftsClientApproved,
  resolveClientPortalContext,
  type ClientPendingApprovalItem,
} from "@/lib/facilities/client-portal-scheduling";
import { addDaysToIsoDate } from "@/lib/scheduling/employee-schedule";
import { recordScheduleChange } from "@/lib/scheduling/employee-schedule-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const approvalActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("approve"),
    shiftIds: z.array(z.string().uuid()).min(1).max(50),
  }),
  z.object({
    action: z.literal("decline"),
    shiftId: z.string().uuid(),
    reason: z.string().trim().min(1).max(160),
    note: z.string().trim().max(500).nullable().optional(),
  }),
]);

export async function GET(request: Request) {
  try {
    const ctx = await resolveClientPortalContext(request);
    if (ctx instanceof NextResponse) return ctx;

    if (ctx.permissions.approveAssignmentsMode === "off") {
      return NextResponse.json({ approvals: [], mode: "off", autoApproveHours: 0 });
    }

    const start = easternDateString(new Date());
    const end = addDaysToIsoDate(start, 21);

    const bundle = await loadClientScheduleBundle({
      sb: ctx.sb,
      tenantId: ctx.tenantId,
      clientId: ctx.clientId,
      workspace: ctx.workspace,
      permissions: ctx.permissions,
      allowedDepartmentIds: ctx.scope.departmentIds,
      start,
      end,
    });

    const approvals: ClientPendingApprovalItem[] = bundle.shifts
      .filter((s) => !s.cancelled_at && s.client_approval_status === "pending" && Boolean(s.worker_id))
      .map((s) => ({
        shiftId: s.id,
        facilityId: s.facility_id,
        facilityName: s.facility_name,
        departmentId: s.department_id,
        departmentName: s.department_name,
        position: s.title,
        workDate: s.work_date,
        startTime: s.start_time,
        endTime: s.end_time,
        workerId: s.worker_id!,
        workerName: s.worker_name ?? "Proposed worker",
        workerRole: s.worker_role,
        proposedAt: s.proposed_at ?? `${s.work_date}T00:00:00Z`,
        autoApproveAt: s.auto_approve_at,
        credentialOk: s.credential_ok,
        missingCredentials: s.missing_credentials,
        expiredCredentials: s.expired_credentials,
        qualificationOk: s.qualification_ok,
        reliabilityScore: s.reliability_score,
        billRatePerHour: s.bill_rate_per_hour,
      }));

    return NextResponse.json({
      approvals,
      mode: ctx.permissions.approveAssignmentsMode,
      autoApproveHours: ctx.permissions.autoApproveHours,
    });
  } catch (error) {
    console.error("[client-portal/approvals GET]", error);
    return NextResponse.json({ error: "Could not load pending approvals." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await resolveClientPortalContext(request);
    if (ctx instanceof NextResponse) return ctx;

    if (!canClientPerform(ctx.permissions, ctx.scope.portalRole, "approveAssign")) {
      return NextResponse.json(
        { error: "Approving assignments is not enabled for your account." },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = approvalActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid approval payload." }, { status: 400 });
    }

    const facilityIds = new Set(ctx.workspace.facilities.map((f) => f.id));
    const nowIso = new Date().toISOString();

    if (parsed.data.action === "approve") {
      const { data: shifts, error: fetchErr } = await ctx.sb
        .from("employee_schedule_shifts")
        .select("id,facility_id,department_id,worker_id,work_date,title,client_approval_status,cancelled_at")
        .eq("tenant_id", ctx.tenantId)
        .in("id", parsed.data.shiftIds);
      if (fetchErr) throw fetchErr;

      const eligible = (shifts ?? []).filter(
        (s) =>
          !s.cancelled_at &&
          Boolean(s.worker_id) &&
          s.client_approval_status === "pending" &&
          facilityIds.has(String(s.facility_id)) &&
          (ctx.scope.portalRole !== "manager" ||
            ctx.scope.departmentIds.length === 0 ||
            !s.department_id ||
            ctx.scope.departmentIds.includes(String(s.department_id)))
      );

      if (!eligible.length) {
        return NextResponse.json({ error: "No eligible pending assignments found." }, { status: 404 });
      }

      const eligibleIds = eligible.map((s) => String(s.id));
      await markShiftsClientApproved(ctx.sb, ctx.tenantId, eligibleIds, ctx.permissions.approveAssignmentsMode);
      for (const s of eligible) {
        const { error: approvalErr } = await ctx.sb
          .from("assignment_approvals")
          .update({
            status: "approved",
            decided_at: nowIso,
            decided_by: ctx.auth.userId,
            decided_by_name: ctx.actorName,
          })
          .eq("tenant_id", ctx.tenantId)
          .eq("shift_id", String(s.id))
          .eq("worker_id", String(s.worker_id))
          .eq("status", "pending");
        if (approvalErr) throw approvalErr;
      }

      await Promise.all(
        eligible.map((s) =>
          recordScheduleChange(ctx.sb, ctx.tenantId, {
            shiftId: String(s.id),
            changeType: "client_approved",
            summary: `${ctx.clientName} (${ctx.actorName}) approved proposed worker for ${s.title} on ${s.work_date}`,
            facilityId: String(s.facility_id),
            departmentId: s.department_id ? String(s.department_id) : null,
            workDate: String(s.work_date),
            workerId: s.worker_id ? String(s.worker_id) : null,
          })
        )
      );

      return NextResponse.json({ ok: true, approvedCount: eligibleIds.length });
    }

    // Decline proposed worker
    const { shiftId, reason, note } = parsed.data;
    const { data: shift, error: shiftErr } = await ctx.sb
      .from("employee_schedule_shifts")
      .select("id,facility_id,department_id,worker_id,work_date,title,client_approval_status,cancelled_at")
      .eq("tenant_id", ctx.tenantId)
      .eq("id", shiftId)
      .maybeSingle();

    if (shiftErr) throw shiftErr;
    if (!shift || shift.cancelled_at || !facilityIds.has(String(shift.facility_id))) {
      return NextResponse.json({ error: "Shift not found or outside scope." }, { status: 404 });
    }
    if (!shift.worker_id || shift.client_approval_status !== "pending") {
      return NextResponse.json({ error: "This shift has no assignment waiting for approval." }, { status: 409 });
    }
    if (
      ctx.scope.portalRole === "manager" &&
      ctx.scope.departmentIds.length > 0 &&
      shift.department_id &&
      !ctx.scope.departmentIds.includes(String(shift.department_id))
    ) {
      return NextResponse.json({ error: "Shift is outside your department scope." }, { status: 403 });
    }

    const prevWorkerId = String(shift.worker_id);
    const { error: shiftUpdateErr } = await ctx.sb
      .from("employee_schedule_shifts")
      .update({
        client_approval_status: "declined",
        worker_id: null,
        status: "open",
        confirmed_at: null,
      })
      .eq("tenant_id", ctx.tenantId)
      .eq("id", shiftId);
    if (shiftUpdateErr) throw shiftUpdateErr;

    const { error: approvalErr } = await ctx.sb
      .from("assignment_approvals")
      .update({
        status: "declined",
        decided_at: nowIso,
        decided_by: ctx.auth.userId,
        decided_by_name: ctx.actorName,
        decline_reason: reason,
        decline_note: note ?? null,
      })
      .eq("tenant_id", ctx.tenantId)
      .eq("shift_id", shiftId)
      .eq("worker_id", prevWorkerId)
      .eq("status", "pending");
    if (approvalErr) throw approvalErr;

    await recordScheduleChange(ctx.sb, ctx.tenantId, {
      shiftId,
      changeType: "client_declined",
      summary: `${ctx.clientName} (${ctx.actorName}) declined proposed worker for ${shift.title} on ${shift.work_date}: ${reason}`,
      facilityId: String(shift.facility_id),
      departmentId: shift.department_id ? String(shift.department_id) : null,
      workDate: String(shift.work_date),
      previousWorkerId: prevWorkerId,
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[client-portal/approvals POST]", error);
    return NextResponse.json({ error: "Could not process approval decision." }, { status: 500 });
  }
}
