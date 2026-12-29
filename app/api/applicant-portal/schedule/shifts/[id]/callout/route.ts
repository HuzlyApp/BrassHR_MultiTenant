import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApprovedApplicant } from "@/lib/applicant-portal/request";
import { resolveEmploymentWorkerId } from "@/lib/applicant-portal/employment-worker";
import { transitionEmployeeScheduleShiftStatus } from "@/lib/scheduling/employee-schedule-service";
import { parseRequiredUuid } from "@/lib/validation/uuid";

export const runtime = "nodejs";

const calloutSchema = z
  .object({
    reason: z.string().trim().min(1, "Select a reason for calling out.").max(120),
    note: z.string().trim().max(260).optional(),
  })
  .strict();

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireApprovedApplicant(req);
    if (ctx instanceof NextResponse) return ctx;

    const { id } = await context.params;
    const shiftId = parseRequiredUuid(id ?? "", "shift id");
    if (!shiftId.ok) return NextResponse.json({ error: shiftId.error }, { status: 400 });

    const raw = await req.json().catch(() => null);
    const parsed = calloutSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid call-out request." },
        { status: 400 },
      );
    }

    const workerId = await resolveEmploymentWorkerId(ctx.supabase, ctx.applicant.tenant_id, ctx.applicant.id);
    if (!workerId) {
      return NextResponse.json({ error: "No employment record is linked to this account." }, { status: 404 });
    }

    const { data: shiftRow, error: shiftErr } = await ctx.supabase
      .from("employee_schedule_shifts")
      .select("id, worker_id, status, is_published")
      .eq("tenant_id", ctx.applicant.tenant_id)
      .eq("id", shiftId.value)
      .maybeSingle();
    if (shiftErr) throw shiftErr;
    if (!shiftRow) return NextResponse.json({ error: "Shift not found." }, { status: 404 });
    if (shiftRow.worker_id !== workerId) {
      return NextResponse.json({ error: "Only your own assigned shift can be called out." }, { status: 403 });
    }
    if (!shiftRow.is_published) {
      return NextResponse.json({ error: "This shift is not published yet." }, { status: 400 });
    }
    if (shiftRow.status === "callout") {
      return NextResponse.json({ error: "Call-out was already sent for this shift." }, { status: 409 });
    }

    const combinedReason = parsed.data.note
      ? `${parsed.data.reason}: ${parsed.data.note}`.slice(0, 400)
      : parsed.data.reason;

    const updated = await transitionEmployeeScheduleShiftStatus(
      ctx.supabase,
      ctx.applicant.tenant_id,
      shiftId.value,
      "callout",
      combinedReason,
    );

    return NextResponse.json({
      shift: {
        id: updated.id,
        status: updated.status,
        calloutReason: updated.calloutReason ?? combinedReason,
      },
    });
  } catch (error) {
    console.error("[applicant-portal/schedule/shifts callout]", error);
    const message = error instanceof Error ? error.message : "Failed to record call-out.";
    const status = /not found/i.test(message) ? 404 : /assigned|plain text|required/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: status === 500 ? "Failed to record call-out." : message }, { status });
  }
}
