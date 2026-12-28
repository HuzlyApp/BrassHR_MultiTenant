import { NextResponse } from "next/server";
import { z } from "zod";
import { easternDateString } from "@/lib/datetime/eastern";
import { canClientPerform } from "@/lib/facilities/client-portal-permissions";
import { resolveClientPortalContext } from "@/lib/facilities/client-portal-scheduling";
import { recordScheduleChange } from "@/lib/scheduling/employee-schedule-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const flagPayloadSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("flag"),
    shiftId: z.string().uuid(),
    flagType: z.enum(["late", "noshow", "early"]),
    note: z.string().trim().max(500).nullable().optional(),
  }),
  z.object({
    action: z.literal("rate"),
    shiftId: z.string().uuid(),
    rating: z.number().int().min(1).max(5),
    note: z.string().trim().max(500).nullable().optional(),
    doNotReturn: z.boolean().optional().default(false),
  }),
  z.object({
    action: z.literal("dnr"),
    shiftId: z.string().uuid(),
    reason: z.string().trim().min(1).max(160),
    note: z.string().trim().max(500).nullable().optional(),
  }),
]);

async function applyDoNotReturn(input: {
  ctx: Exclude<Awaited<ReturnType<typeof resolveClientPortalContext>>, NextResponse>;
  workerId: string;
  reason: string;
}) {
  const { ctx, workerId, reason } = input;
  const facilityIds = ctx.workspace.facilities.map((f) => f.id);
  const todayStr = easternDateString(new Date());

  // Mark qualification revoked for this client so agency eligibility ranking excludes them.
  const { data: existingQual, error: qualLookupErr } = await ctx.sb
    .from("worker_qualifications")
    .select("id")
    .eq("tenant_id", ctx.tenantId)
    .eq("worker_id", workerId)
    .eq("client_id", ctx.clientId)
    .is("facility_id", null)
    .maybeSingle();
  if (qualLookupErr) throw qualLookupErr;

  const dnrNote = `Marked Do Not Return by ${ctx.clientName}: ${reason}`;
  const { error: qualWriteErr } = existingQual?.id
    ? await ctx.sb
        .from("worker_qualifications")
        .update({ status: "revoked", notes: dnrNote })
        .eq("tenant_id", ctx.tenantId)
        .eq("id", existingQual.id)
    : await ctx.sb.from("worker_qualifications").insert({
        tenant_id: ctx.tenantId,
        worker_id: workerId,
        client_id: ctx.clientId,
        facility_id: null,
        status: "revoked",
        notes: dnrNote,
      });
  if (qualWriteErr) throw qualWriteErr;

  // Unassign any future confirmed/unconfirmed shifts for this worker at this client's facilities.
  if (facilityIds.length > 0) {
    const { error: unassignErr } = await ctx.sb
      .from("employee_schedule_shifts")
      .update({
        worker_id: null,
        status: "open",
        confirmed_at: null,
        client_approval_status: null,
      })
      .eq("tenant_id", ctx.tenantId)
      .eq("worker_id", workerId)
      .in("facility_id", facilityIds)
      .gt("work_date", todayStr)
      .is("cancelled_at", null);
    if (unassignErr) throw unassignErr;
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await resolveClientPortalContext(request);
    if (ctx instanceof NextResponse) return ctx;

    const body = await request.json().catch(() => null);
    const parsed = flagPayloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid flag or rating details." }, { status: 400 });
    }

    const input = parsed.data;
    const requiredPerm = input.action === "flag" ? "attendance" : "rate";
    if (!canClientPerform(ctx.permissions, ctx.scope.portalRole, requiredPerm)) {
      return NextResponse.json(
        {
          error:
            input.action === "flag"
              ? "Attendance flagging is not enabled for your account."
              : "Rating and do-not-return are not enabled for your account.",
        },
        { status: 403 }
      );
    }

    const { data: shift, error: shiftErr } = await ctx.sb
      .from("employee_schedule_shifts")
      .select("id,facility_id,department_id,worker_id,work_date,title,cancelled_at")
      .eq("tenant_id", ctx.tenantId)
      .eq("id", input.shiftId)
      .maybeSingle();

    if (shiftErr) throw shiftErr;
    if (!shift || !shift.worker_id) {
      return NextResponse.json({ error: "Assigned shift not found." }, { status: 404 });
    }

    const facilityAllowed = ctx.workspace.facilities.some((f) => f.id === shift.facility_id);
    if (!facilityAllowed) {
      return NextResponse.json({ error: "Shift is outside your authorized scope." }, { status: 403 });
    }
    if (
      ctx.scope.portalRole === "manager" &&
      ctx.scope.departmentIds.length > 0 &&
      shift.department_id &&
      !ctx.scope.departmentIds.includes(String(shift.department_id))
    ) {
      return NextResponse.json({ error: "Shift is outside your department scope." }, { status: 403 });
    }

    const workerId = String(shift.worker_id);

    if (input.action === "flag") {
      const { error: insertErr } = await ctx.sb.from("client_shift_flag").insert({
        tenant_id: ctx.tenantId,
        client_id: ctx.clientId,
        facility_id: shift.facility_id,
        shift_id: shift.id,
        worker_id: workerId,
        flag_type: input.flagType,
        note: input.note ?? null,
        created_by: ctx.auth.userId,
        created_by_name: ctx.actorName,
      });
      if (insertErr) throw insertErr;

      await recordScheduleChange(ctx.sb, ctx.tenantId, {
        shiftId: shift.id,
        changeType: "client_attendance_flag",
        summary: `${ctx.clientName} flagged ${input.flagType} for ${shift.title} on ${shift.work_date}${input.note ? `: ${input.note}` : ""}`,
        facilityId: shift.facility_id,
        departmentId: shift.department_id,
        workDate: shift.work_date,
        workerId,
      });

      return NextResponse.json({ ok: true }, { status: 201 });
    }

    if (input.action === "rate") {
      const { error: insertErr } = await ctx.sb.from("client_shift_flag").insert({
        tenant_id: ctx.tenantId,
        client_id: ctx.clientId,
        facility_id: shift.facility_id,
        shift_id: shift.id,
        worker_id: workerId,
        flag_type: "rating",
        rating: input.rating,
        do_not_return: input.doNotReturn,
        note: input.note ?? null,
        created_by: ctx.auth.userId,
        created_by_name: ctx.actorName,
      });
      if (insertErr) throw insertErr;

      if (input.doNotReturn) {
        await applyDoNotReturn({
          ctx,
          workerId,
          reason: input.note || `Rated ${input.rating}/5 with Do Not Return`,
        });
      }

      return NextResponse.json({ ok: true }, { status: 201 });
    }

    // Dedicated DNR
    const { error: insertErr } = await ctx.sb.from("client_shift_flag").insert({
      tenant_id: ctx.tenantId,
      client_id: ctx.clientId,
      facility_id: shift.facility_id,
      shift_id: shift.id,
      worker_id: workerId,
      flag_type: "dnr",
      do_not_return: true,
      reason: input.reason,
      note: input.note ?? null,
      created_by: ctx.auth.userId,
      created_by_name: ctx.actorName,
    });
    if (insertErr) throw insertErr;

    await applyDoNotReturn({
      ctx,
      workerId,
      reason: input.note ? `${input.reason} · ${input.note}` : input.reason,
    });

    await recordScheduleChange(ctx.sb, ctx.tenantId, {
      shiftId: shift.id,
      changeType: "client_dnr",
      summary: `${ctx.clientName} marked worker Do Not Return (${input.reason})`,
      facilityId: shift.facility_id,
      departmentId: shift.department_id,
      workDate: shift.work_date,
      workerId,
    });

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    console.error("[client-portal/flags POST]", error);
    return NextResponse.json({ error: "Could not save shift flag or rating." }, { status: 500 });
  }
}
