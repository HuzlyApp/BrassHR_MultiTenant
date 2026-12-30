import { NextRequest, NextResponse } from "next/server";
import { requireApprovedApplicant } from "@/lib/applicant-portal/request";
import { resolveEmploymentWorkerId } from "@/lib/applicant-portal/employment-worker";
import { loadWorkerAvailability, saveWorkerAvailability, type AvailabilityDateInput } from "@/lib/scheduling/schedule-admin-service";
import { loadTenantSchedulingRules } from "@/lib/scheduling/scheduling-rules";
import type { ScheduleAvailabilityDay } from "@/lib/scheduling/employee-schedule";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireApprovedApplicant(req);
    if (ctx instanceof NextResponse) return ctx;
    const workerId = await resolveEmploymentWorkerId(ctx.supabase, ctx.applicant.tenant_id, ctx.applicant.id);
    if (!workerId) return NextResponse.json({ error: "No employment record is linked to this account." }, { status: 404 });
    const availability = await loadWorkerAvailability(ctx.supabase, ctx.applicant.tenant_id, workerId);
    return NextResponse.json(availability);
  } catch (error) {
    console.error("[applicant-portal/availability GET]", error);
    return NextResponse.json({ error: "Failed to load availability." }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const ctx = await requireApprovedApplicant(req);
    if (ctx instanceof NextResponse) return ctx;
    const workerId = await resolveEmploymentWorkerId(ctx.supabase, ctx.applicant.tenant_id, ctx.applicant.id);
    if (!workerId) return NextResponse.json({ error: "No employment record is linked to this account." }, { status: 404 });
    const rules = await loadTenantSchedulingRules(ctx.supabase, ctx.applicant.tenant_id);
    if (!rules.availabilityChangesImmediate) {
      return NextResponse.json(
        {
          error:
            "Availability changes need scheduler approval for this organization. Ask your manager to update availability.",
          code: "AVAILABILITY_APPROVAL_REQUIRED",
        },
        { status: 409 },
      );
    }
    const current = await loadWorkerAvailability(ctx.supabase, ctx.applicant.tenant_id, workerId);
    const body = (await req.json().catch(() => ({}))) as {
      days?: ScheduleAvailabilityDay[];
      unavailableDates?: AvailabilityDateInput[];
    };
    const saved = await saveWorkerAvailability(ctx.supabase, ctx.applicant.tenant_id, {
      workerId,
      maxHoursPerWeek: current.maxHoursPerWeek,
      days: Array.isArray(body.days) ? body.days : current.days,
      unavailableDates: Array.isArray(body.unavailableDates) ? body.unavailableDates : current.unavailableDateNotes ?? current.unavailableDates,
    });
    return NextResponse.json(saved);
  } catch (error) {
    console.error("[applicant-portal/availability PUT]", error);
    const message = error instanceof Error ? error.message : "Failed to save availability.";
    const status = /not found|required|must/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: status === 400 ? message : "Failed to save availability." }, { status });
  }
}
