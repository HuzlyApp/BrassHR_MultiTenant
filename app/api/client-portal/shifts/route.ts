import { NextResponse } from "next/server";
import { z } from "zod";
import { addDaysToIsoDate } from "@/lib/scheduling/employee-schedule";
import { recordScheduleChange } from "@/lib/scheduling/employee-schedule-service";
import { canClientPerform } from "@/lib/facilities/client-portal-permissions";
import { resolveClientPortalContext } from "@/lib/facilities/client-portal-scheduling";
import { easternDateString, easternWallClockToDate } from "@/lib/datetime/eastern";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const createShiftSchema = z.object({
  facilityId: z.string().uuid(),
  departmentId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(1).max(120),
  workDate: z.string().regex(DATE_RE),
  startTime: z.string().regex(TIME_RE),
  endTime: z.string().regex(TIME_RE),
  count: z.number().int().min(1).max(6).default(1),
  notes: z.string().trim().max(1000).nullable().optional(),
  repeatNextWeek: z.boolean().optional().default(false),
  tags: z.array(z.string().trim().min(1).max(60)).max(8).optional().default([]),
});

const patchShiftSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("edit"),
    shiftId: z.string().uuid(),
    startTime: z.string().regex(TIME_RE),
    endTime: z.string().regex(TIME_RE),
    notes: z.string().trim().max(1000).nullable().optional(),
  }),
  z.object({
    action: z.literal("cancel"),
    shiftId: z.string().uuid(),
    reason: z.string().trim().min(1).max(160),
    note: z.string().trim().max(500).nullable().optional(),
  }),
]);

function logAccessEventError(error: unknown) {
  if (error) console.error("[client-portal/shifts] facility access event insert failed:", error);
}

function hoursUntilShift(workDate: string, startTime: string): number {
  const [y, m, d] = workDate.slice(0, 10).split("-").map(Number);
  const [hh, mm] = startTime.split(":").map(Number);
  const shiftStart = easternWallClockToDate(y, m, d, hh || 0, mm || 0);
  return (shiftStart.getTime() - Date.now()) / 3_600_000;
}

export async function POST(request: Request) {
  try {
    const ctx = await resolveClientPortalContext(request);
    if (ctx instanceof NextResponse) return ctx;

    if (!canClientPerform(ctx.permissions, ctx.scope.portalRole, "create")) {
      return NextResponse.json({ error: "Adding shifts is not enabled for your account." }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const parsed = createShiftSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid shift request details." }, { status: 400 });
    }

    const input = parsed.data;
    if (input.startTime.slice(0, 5) === input.endTime.slice(0, 5)) {
      return NextResponse.json({ error: "End time must differ from start time." }, { status: 400 });
    }

    const todayStr = easternDateString(new Date());
    if (input.workDate < todayStr) {
      return NextResponse.json({ error: "Cannot request shifts in the past." }, { status: 400 });
    }

    const facility = ctx.workspace.facilities.find((f) => f.id === input.facilityId);
    if (!facility) {
      return NextResponse.json({ error: "Facility is outside your authorized scope." }, { status: 403 });
    }

    if (ctx.scope.portalRole === "manager" && ctx.scope.departmentIds.length > 0) {
      if (!input.departmentId || !ctx.scope.departmentIds.includes(input.departmentId)) {
        return NextResponse.json({ error: "Department is outside your assigned scope." }, { status: 403 });
      }
    }

    const dates = input.repeatNextWeek
      ? [input.workDate, addDaysToIsoDate(input.workDate, 7)]
      : [input.workDate];

    const rowsToInsert = dates.flatMap((workDate) =>
      Array.from({ length: input.count }, () => ({
        tenant_id: ctx.tenantId,
        worker_id: null,
        facility_id: input.facilityId,
        department_id: input.departmentId ?? null,
        work_date: workDate,
        start_time: input.startTime.slice(0, 5),
        end_time: input.endTime.slice(0, 5),
        title: input.title,
        notes: input.notes ?? null,
        status: "open",
        tags: input.tags,
        is_published: true,
        is_dirty: false,
        requested_by_client: true,
        requested_by_user_id: ctx.auth.userId,
      }))
    );

    const { data: inserted, error: insertError } = await ctx.sb
      .from("employee_schedule_shifts")
      .insert(rowsToInsert)
      .select("id,work_date,start_time,end_time,title,facility_id,department_id");

    if (insertError) throw insertError;

    const first = (inserted ?? [])[0] as { id: string } | undefined;
    const [, accessEvent] = await Promise.all([
      recordScheduleChange(ctx.sb, ctx.tenantId, {
        shiftId: first?.id ?? null,
        changeType: "client_requested",
        summary: `${ctx.clientName} (${ctx.actorName}) requested ${rowsToInsert.length} × ${input.title} on ${input.workDate}`,
        facilityId: input.facilityId,
        departmentId: input.departmentId ?? null,
        workDate: input.workDate,
      }),
      ctx.sb.from("facility_access_events").insert({
        tenant_id: ctx.tenantId,
        facility_id: input.facilityId,
        actor_user_id: ctx.auth.userId,
        action: "client_shift.requested",
        details: {
          title: input.title,
          work_date: input.workDate,
          count: rowsToInsert.length,
          actor_name: ctx.actorName,
        },
      }),
    ]);
    logAccessEventError(accessEvent.error);

    return NextResponse.json({ created: inserted ?? [], count: rowsToInsert.length }, { status: 201 });
  } catch (error) {
    console.error("[client-portal/shifts POST]", error);
    return NextResponse.json({ error: "Could not create shift request." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await resolveClientPortalContext(request);
    if (ctx instanceof NextResponse) return ctx;

    const body = await request.json().catch(() => null);
    const parsed = patchShiftSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid shift update payload." }, { status: 400 });
    }

    const input = parsed.data;
    const neededPerm = input.action === "edit" ? "edit" : "cancel";
    if (!canClientPerform(ctx.permissions, ctx.scope.portalRole, neededPerm)) {
      return NextResponse.json(
        { error: input.action === "edit" ? "Editing shifts is not enabled for your account." : "Cancelling shifts is not enabled for your account." },
        { status: 403 }
      );
    }

    const { data: shift, error: shiftErr } = await ctx.sb
      .from("employee_schedule_shifts")
      .select("id,tenant_id,facility_id,department_id,worker_id,work_date,start_time,end_time,title,cancelled_at")
      .eq("tenant_id", ctx.tenantId)
      .eq("id", input.shiftId)
      .maybeSingle();

    if (shiftErr) throw shiftErr;
    if (!shift) return NextResponse.json({ error: "Shift not found." }, { status: 404 });

    const facilityAllowed = ctx.workspace.facilities.some((f) => f.id === shift.facility_id);
    if (!facilityAllowed) {
      return NextResponse.json({ error: "Shift is outside your authorized facilities." }, { status: 403 });
    }
    if (ctx.scope.portalRole === "manager" && ctx.scope.departmentIds.length > 0) {
      if (shift.department_id && !ctx.scope.departmentIds.includes(shift.department_id)) {
        return NextResponse.json({ error: "Shift is outside your department scope." }, { status: 403 });
      }
    }
    if (shift.cancelled_at) {
      return NextResponse.json({ error: "Shift is already cancelled." }, { status: 400 });
    }

    const todayStr = easternDateString(new Date());
    if (String(shift.work_date).slice(0, 10) < todayStr) {
      return NextResponse.json({ error: "Past shifts cannot be modified." }, { status: 400 });
    }

    if (input.action === "edit") {
      if (input.startTime.slice(0, 5) === input.endTime.slice(0, 5)) {
        return NextResponse.json({ error: "End time must differ from start time." }, { status: 400 });
      }
      const { error: updateErr } = await ctx.sb
        .from("employee_schedule_shifts")
        .update({
          start_time: input.startTime.slice(0, 5),
          end_time: input.endTime.slice(0, 5),
          notes: input.notes ?? null,
        })
        .eq("id", shift.id)
        .eq("tenant_id", ctx.tenantId);
      if (updateErr) throw updateErr;

      const [, editEvent] = await Promise.all([
        recordScheduleChange(ctx.sb, ctx.tenantId, {
          shiftId: shift.id,
          changeType: "client_edited",
          summary: `${ctx.clientName} (${ctx.actorName}) updated ${shift.title} on ${shift.work_date} to ${input.startTime.slice(0, 5)}–${input.endTime.slice(0, 5)}`,
          facilityId: shift.facility_id,
          departmentId: shift.department_id,
          workDate: shift.work_date,
          workerId: shift.worker_id,
        }),
        ctx.sb.from("facility_access_events").insert({
          tenant_id: ctx.tenantId,
          facility_id: shift.facility_id,
          actor_user_id: ctx.auth.userId,
          action: "client_shift.edited",
          details: { shift_id: shift.id, actor_name: ctx.actorName },
        }),
      ]);
      logAccessEventError(editEvent.error);

      return NextResponse.json({ ok: true });
    }

    // Cancel shift with late-cancel cutoff evaluation
    const hrsUntil = hoursUntilShift(String(shift.work_date), String(shift.start_time));
    const lateCancel = hrsUntil < ctx.permissions.cancellationCutoffHours;
    const cancelReason = input.note ? `${input.reason} · ${input.note}` : input.reason;

    const { error: cancelErr } = await ctx.sb
      .from("employee_schedule_shifts")
      .update({
        cancelled_at: new Date().toISOString(),
        cancelled_by: ctx.auth.userId,
        cancel_reason: cancelReason,
        late_cancel: lateCancel,
      })
      .eq("id", shift.id)
      .eq("tenant_id", ctx.tenantId);
    if (cancelErr) throw cancelErr;

    const [, cancelEvent] = await Promise.all([
      recordScheduleChange(ctx.sb, ctx.tenantId, {
        shiftId: shift.id,
        changeType: "client_cancelled",
        summary: `${ctx.clientName} (${ctx.actorName}) cancelled ${shift.title} on ${shift.work_date}${lateCancel ? " (late cancel)" : ""}: ${cancelReason}`,
        facilityId: shift.facility_id,
        departmentId: shift.department_id,
        workDate: shift.work_date,
        workerId: shift.worker_id,
      }),
      ctx.sb.from("facility_access_events").insert({
        tenant_id: ctx.tenantId,
        facility_id: shift.facility_id,
        actor_user_id: ctx.auth.userId,
        action: "client_shift.cancelled",
        details: {
          shift_id: shift.id,
          late_cancel: lateCancel,
          cutoff_hours: ctx.permissions.cancellationCutoffHours,
          reason: cancelReason,
          actor_name: ctx.actorName,
        },
      }),
    ]);
    logAccessEventError(cancelEvent.error);

    return NextResponse.json({ ok: true, lateCancel });
  } catch (error) {
    console.error("[client-portal/shifts PATCH]", error);
    return NextResponse.json({ error: "Could not update shift." }, { status: 500 });
  }
}
