import { NextRequest, NextResponse } from "next/server";
import { requireApprovedApplicant } from "@/lib/applicant-portal/request";
import { resolveEmploymentWorkerId } from "@/lib/applicant-portal/employment-worker";
import { confirmWorkerScheduleShift } from "@/lib/scheduling/employee-schedule-service";
import { parseRequiredUuid } from "@/lib/validation/uuid";

export const runtime = "nodejs";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireApprovedApplicant(req);
    if (ctx instanceof NextResponse) return ctx;
    const { id } = await context.params;
    const shiftId = parseRequiredUuid(id ?? "", "shift id");
    if (!shiftId.ok) return NextResponse.json({ error: shiftId.error }, { status: 400 });
    const workerId = await resolveEmploymentWorkerId(ctx.supabase, ctx.applicant.tenant_id, ctx.applicant.id);
    if (!workerId) return NextResponse.json({ error: "No employment record is linked to this account." }, { status: 404 });
    const shift = await confirmWorkerScheduleShift(ctx.supabase, ctx.applicant.tenant_id, workerId, shiftId.value);
    return NextResponse.json({
      shift: {
        id: shift.id,
        status: shift.status,
        confirmedAt: shift.confirmedAt ?? null,
      },
    });
  } catch (error) {
    console.error("[applicant-portal/schedule/shifts confirm]", error);
    const message = error instanceof Error ? error.message : "Failed to confirm this shift.";
    const status = /not found/i.test(message) ? 404 : /required|only|published/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: status === 500 ? "Failed to confirm this shift." : message }, { status });
  }
}
