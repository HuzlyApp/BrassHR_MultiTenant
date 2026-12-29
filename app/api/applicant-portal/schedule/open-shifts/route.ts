import { NextRequest, NextResponse } from "next/server";
import { requireApprovedApplicant } from "@/lib/applicant-portal/request";
import { isSchedulingRelationMissing } from "@/lib/scheduling/eligibility-service";
import {
  listWorkerOpenShiftsAndOffers,
  submitWorkerShiftClaim,
} from "@/lib/scheduling/open-shifts-service";
import { assertNoWorkerShiftOverlap } from "@/lib/scheduling/employee-schedule-service";
import { EmployeeScheduleConflictError } from "@/lib/scheduling/employee-schedule";
import { parseRequiredUuid } from "@/lib/validation/uuid";
import { easternDateString } from "@/lib/datetime/eastern";

export const runtime = "nodejs";

async function resolveEmploymentWorkerId(
  supabase: Parameters<typeof requireApprovedApplicant>[0] extends never ? never : NonNullable<Awaited<ReturnType<typeof import("@/lib/supabase/service-role").createServiceRoleClient>>>,
  tenantId: string,
  candidateId: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from("workers")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("candidate_id", candidateId)
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw error;
  return (data as { id?: string } | null)?.id ?? null;
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireApprovedApplicant(req);
    if (ctx instanceof NextResponse) return ctx;

    const workerId = await resolveEmploymentWorkerId(
      ctx.supabase,
      ctx.applicant.tenant_id,
      ctx.applicant.id,
    );
    if (!workerId) {
      return NextResponse.json({ edition: "smb", openShifts: [], offers: [], claims: [] });
    }

    const today = easternDateString(new Date());
    const data = await listWorkerOpenShiftsAndOffers(
      ctx.supabase,
      ctx.applicant.tenant_id,
      workerId,
      today,
    );

    return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[applicant-portal/schedule/open-shifts GET]", error);
    return NextResponse.json({ error: "Failed to load open shifts." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireApprovedApplicant(req);
    if (ctx instanceof NextResponse) return ctx;

    const workerId = await resolveEmploymentWorkerId(
      ctx.supabase,
      ctx.applicant.tenant_id,
      ctx.applicant.id,
    );
    if (!workerId) {
      return NextResponse.json({ error: "Employment profile not found." }, { status: 400 });
    }

    const body = (await req.json().catch(() => ({}))) as {
      action?: "claim" | "accept_offer" | "decline_offer";
      shiftId?: string;
      offerId?: string;
      note?: string;
    };

    if (body.action === "claim") {
      const parsedShift = parseRequiredUuid(body.shiftId ?? "", "shift id");
      if (!parsedShift.ok) return NextResponse.json({ error: parsedShift.error }, { status: 400 });
      const result = await submitWorkerShiftClaim(
        ctx.supabase,
        ctx.applicant.tenant_id,
        workerId,
        parsedShift.value,
        body.note ?? null,
      );
      return NextResponse.json(result, { status: 201 });
    }

    if (body.action === "accept_offer" || body.action === "decline_offer") {
      const parsedOffer = parseRequiredUuid(body.offerId ?? "", "offer id");
      if (!parsedOffer.ok) return NextResponse.json({ error: parsedOffer.error }, { status: 400 });

      const { data: offer, error: offerErr } = await ctx.supabase
        .from("schedule_shift_offers")
        .select("id, shift_id, status")
        .eq("tenant_id", ctx.applicant.tenant_id)
        .eq("worker_id", workerId)
        .eq("id", parsedOffer.value)
        .maybeSingle();

      if (offerErr) {
        if (isSchedulingRelationMissing(offerErr)) {
          return NextResponse.json({ error: "Offers feature is not migrated yet." }, { status: 400 });
        }
        throw offerErr;
      }
      if (!offer) return NextResponse.json({ error: "Offer not found." }, { status: 404 });
      if (offer.status !== "sent") return NextResponse.json({ error: "Offer is no longer active." }, { status: 409 });

      const nowIso = new Date().toISOString();
      if (body.action === "decline_offer") {
        await ctx.supabase
          .from("schedule_shift_offers")
          .update({ status: "declined", responded_at: nowIso })
          .eq("tenant_id", ctx.applicant.tenant_id)
          .eq("id", offer.id);
        return NextResponse.json({ offerId: offer.id, status: "declined" });
      }

      const { data: shiftRow, error: shiftErr } = await ctx.supabase
        .from("employee_schedule_shifts")
        .select("id, worker_id, title, facility_id, department_id, work_date, start_time, end_time, rate_per_hour, notes")
        .eq("tenant_id", ctx.applicant.tenant_id)
        .eq("id", offer.shift_id)
        .maybeSingle();

      if (shiftErr) throw shiftErr;
      if (!shiftRow || shiftRow.worker_id) {
        return NextResponse.json({ error: "This shift was already claimed or filled." }, { status: 409 });
      }

      await assertNoWorkerShiftOverlap(
        ctx.supabase,
        ctx.applicant.tenant_id,
        {
          workerId,
          facilityId: shiftRow.facility_id,
          departmentId: shiftRow.department_id,
          workDate: String(shiftRow.work_date).slice(0, 10),
          startTime: String(shiftRow.start_time),
          endTime: String(shiftRow.end_time),
          title: String(shiftRow.title),
          ratePerHour: shiftRow.rate_per_hour == null ? null : Number(shiftRow.rate_per_hour),
          notes: shiftRow.notes,
        },
        offer.shift_id,
      );

      let clientApprovalStatus: "pending" | null = null;
      if (shiftRow.facility_id) {
        const { data: fac } = await ctx.supabase
          .from("facility")
          .select("client_id")
          .eq("tenant_id", ctx.applicant.tenant_id)
          .eq("id", shiftRow.facility_id)
          .maybeSingle();
        if (fac?.client_id) {
          const { data: cset } = await ctx.supabase
            .from("client_scheduling_settings")
            .select("approve_assignments_mode")
            .eq("tenant_id", ctx.applicant.tenant_id)
            .eq("client_id", fac.client_id)
            .maybeSingle();
          if (cset && (cset.approve_assignments_mode === "optional" || cset.approve_assignments_mode === "required")) {
            clientApprovalStatus = "pending";
          }
        }
      }

      const updatePayload: Record<string, unknown> = {
        worker_id: workerId,
        status: "confirmed",
        confirmed_at: nowIso,
        is_dirty: false,
        is_published: true,
        ...(clientApprovalStatus ? { client_approval_status: clientApprovalStatus } : {}),
      };

      let assignAttempt = await ctx.supabase
        .from("employee_schedule_shifts")
        .update(updatePayload)
        .eq("tenant_id", ctx.applicant.tenant_id)
        .eq("id", offer.shift_id)
        .is("worker_id", null)
        .select("id")
        .maybeSingle();

      if (assignAttempt.error && /client_approval_status/i.test(assignAttempt.error.message)) {
        delete updatePayload.client_approval_status;
        assignAttempt = await ctx.supabase
          .from("employee_schedule_shifts")
          .update(updatePayload)
          .eq("tenant_id", ctx.applicant.tenant_id)
          .eq("id", offer.shift_id)
          .is("worker_id", null)
          .select("id")
          .maybeSingle();
      }

      if (assignAttempt.error) throw assignAttempt.error;
      if (!assignAttempt.data?.id) {
        return NextResponse.json({ error: "This shift was already claimed or filled." }, { status: 409 });
      }

      await Promise.all([
        ctx.supabase
          .from("schedule_shift_offers")
          .update({ status: "accepted", responded_at: nowIso })
          .eq("tenant_id", ctx.applicant.tenant_id)
          .eq("id", offer.id),
        ctx.supabase
          .from("schedule_shift_offers")
          .update({ status: "withdrawn" })
          .eq("tenant_id", ctx.applicant.tenant_id)
          .eq("shift_id", offer.shift_id)
          .eq("status", "sent")
          .neq("id", offer.id),
        ctx.supabase
          .from("schedule_open_shifts")
          .update({ state: "filled", closed_at: nowIso })
          .eq("tenant_id", ctx.applicant.tenant_id)
          .eq("shift_id", offer.shift_id),
      ]);

      return NextResponse.json({
        offerId: offer.id,
        status: "accepted",
        shiftId: offer.shift_id,
        clientApprovalStatus,
      });
    }

    return NextResponse.json({ error: "Unsupported action." }, { status: 400 });
  } catch (error) {
    console.error("[applicant-portal/schedule/open-shifts POST]", error);
    if (error instanceof EmployeeScheduleConflictError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Failed to submit request.";
    const status = /filled|passed|not open|cannot claim|not migrated/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: status === 400 ? message : "Failed to submit request." }, { status });
  }
}
