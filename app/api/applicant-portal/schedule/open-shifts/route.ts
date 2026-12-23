import { NextRequest, NextResponse } from "next/server";
import { requireApprovedApplicant } from "@/lib/applicant-portal/request";
import { isSchedulingRelationMissing } from "@/lib/scheduling/eligibility-service";
import { submitWorkerShiftClaim } from "@/lib/scheduling/open-shifts-service";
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
      return NextResponse.json({ openShifts: [], offers: [], claims: [] });
    }

    const today = easternDateString(new Date());
    const [openRes, offersRes, claimsRes] = await Promise.all([
      ctx.supabase
        .from("schedule_open_shifts")
        .select(
          "id, shift_id, pickup_rule, incentive_amount, incentive_label, claim_deadline, state, employee_schedule_shifts!inner(id, work_date, start_time, end_time, title, facility_id, rate_per_hour, worker_id)",
        )
        .eq("tenant_id", ctx.applicant.tenant_id)
        .in("state", ["posted", "notified", "claimed"])
        .gte("employee_schedule_shifts.work_date", today)
        .is("employee_schedule_shifts.worker_id", null),
      ctx.supabase
        .from("schedule_shift_offers")
        .select(
          "id, shift_id, mode, status, message, expires_at, created_at, employee_schedule_shifts!inner(id, work_date, start_time, end_time, title, facility_id, rate_per_hour)",
        )
        .eq("tenant_id", ctx.applicant.tenant_id)
        .eq("worker_id", workerId)
        .eq("status", "sent"),
      ctx.supabase
        .from("schedule_shift_claims")
        .select("id, shift_id, status, note, decision_note, created_at")
        .eq("tenant_id", ctx.applicant.tenant_id)
        .eq("worker_id", workerId)
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

    return NextResponse.json({
      openShifts: !openRes.error || isSchedulingRelationMissing(openRes.error) ? (openRes.data ?? []) : [],
      offers: !offersRes.error || isSchedulingRelationMissing(offersRes.error) ? (offersRes.data ?? []) : [],
      claims: !claimsRes.error || isSchedulingRelationMissing(claimsRes.error) ? (claimsRes.data ?? []) : [],
    });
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

      const { data: assignRes, error: assignErr } = await ctx.supabase
        .from("employee_schedule_shifts")
        .update({
          worker_id: workerId,
          status: "confirmed",
          confirmed_at: nowIso,
          is_dirty: true,
          is_published: false,
        })
        .eq("tenant_id", ctx.applicant.tenant_id)
        .eq("id", offer.shift_id)
        .is("worker_id", null)
        .select("id")
        .maybeSingle();

      if (assignErr) throw assignErr;
      if (!assignRes?.id) {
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

      return NextResponse.json({ offerId: offer.id, status: "accepted", shiftId: offer.shift_id });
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
