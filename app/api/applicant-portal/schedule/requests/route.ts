import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { easternDateString } from "@/lib/datetime/eastern";
import { requireApprovedApplicant } from "@/lib/applicant-portal/request";
import { resolveEmploymentWorkerId } from "@/lib/applicant-portal/employment-worker";
import { isSchedulingRelationMissing } from "@/lib/scheduling/eligibility-service";
import { previewTimeOffShiftConflicts } from "@/lib/scheduling/time-off-service";
import { OFF_TYPES } from "@/lib/scheduling/v1-contract";

export const runtime = "nodejs";

const CLOCK_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

const dropSchema = z
  .object({
    kind: z.literal("drop"),
    shiftId: z.uuid(),
    reason: z.string().trim().min(3, "Add a short reason so your coordinator understands.").max(2000),
  })
  .strict();

const swapSchema = z
  .object({
    kind: z.literal("swap"),
    shiftId: z.uuid(),
    targetWorkerId: z.uuid(),
    targetShiftId: z.uuid(),
    reason: z.string().trim().min(3, "Add a short reason so your coordinator understands.").max(2000),
  })
  .strict();

const timeOffSchema = z
  .object({
    kind: z.literal("time_off"),
    offType: z.enum(OFF_TYPES),
    startDate: z.iso.date(),
    endDate: z.iso.date(),
    allDay: z.boolean().default(true),
    startTime: z.string().regex(CLOCK_RE, "Invalid start time").nullable().optional(),
    endTime: z.string().regex(CLOCK_RE, "Invalid end time").nullable().optional(),
    note: z.string().trim().max(2000).nullable().optional(),
    previewOnly: z.boolean().optional(),
  })
  .strict()
  .refine((v) => v.endDate >= v.startDate, "End date must be on or after start date.")
  .refine(
    (v) => v.allDay || (Boolean(v.startTime) && Boolean(v.endTime) && String(v.endTime) > String(v.startTime)),
    "End time must be after start time for partial-day requests.",
  );

const createSchema = z.discriminatedUnion("kind", [dropSchema, swapSchema, timeOffSchema]);

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireApprovedApplicant(req);
    if (ctx instanceof NextResponse) return ctx;

    const tenantId = ctx.applicant.tenant_id;
    const workerId = await resolveEmploymentWorkerId(ctx.supabase, tenantId, ctx.applicant.id);
    const shiftIdParam = req.nextUrl.searchParams.get("swapOptionsForShiftId")?.trim() ?? "";

    // Load swap coworker shift options for a specific shift if requested.
    if (shiftIdParam && workerId) {
      const today = easternDateString(new Date());
      const { data: sourceShift } = await ctx.supabase
        .from("employee_schedule_shifts")
        .select("id, title, work_date")
        .eq("tenant_id", tenantId)
        .eq("id", shiftIdParam)
        .eq("worker_id", workerId)
        .maybeSingle();

      if (!sourceShift) {
        return NextResponse.json({ swapOptions: [] }, { headers: { "Cache-Control": "private, no-store" } });
      }

      const { data: peerShifts } = await ctx.supabase
        .from("employee_schedule_shifts")
        .select("id, worker_id, work_date, start_time, end_time, title, facility_id")
        .eq("tenant_id", tenantId)
        .eq("is_published", true)
        .neq("worker_id", workerId)
        .not("worker_id", "is", null)
        .neq("status", "callout")
        .gte("work_date", today)
        .order("work_date", { ascending: true })
        .order("start_time", { ascending: true })
        .limit(60);

      const peerRows = (peerShifts ?? []) as Array<{
        id: string;
        worker_id: string;
        work_date: string;
        start_time: string;
        end_time: string;
        title: string;
        facility_id: string | null;
      }>;
      const peerWorkerIds = [...new Set(peerRows.map((r) => r.worker_id))];
      const peerFacIds = [...new Set(peerRows.map((r) => r.facility_id).filter(Boolean))] as string[];

      const [workersRes, facRes] = await Promise.all([
        peerWorkerIds.length
          ? ctx.supabase
              .from("workers")
              .select("id, first_name, last_name, primary_position, job_role")
              .eq("tenant_id", tenantId)
              .in("id", peerWorkerIds)
          : Promise.resolve({ data: [], error: null }),
        peerFacIds.length
          ? ctx.supabase.from("facility").select("id, name").eq("tenant_id", tenantId).in("id", peerFacIds)
          : Promise.resolve({ data: [], error: null }),
      ]);

      const workerById = new Map(
        ((workersRes.data ?? []) as Array<{
          id: string;
          first_name?: string | null;
          last_name?: string | null;
          primary_position?: string | null;
          job_role?: string | null;
        }>).map((w) => [
          w.id,
          {
            name: `${w.first_name ?? ""} ${w.last_name ?? ""}`.trim() || "Coworker",
            position: (w.primary_position ?? w.job_role ?? "").trim(),
          },
        ]),
      );
      const facById = new Map(
        ((facRes.data ?? []) as Array<{ id: string; name?: string | null }>).map((f) => [f.id, f.name ?? null]),
      );

      const sourceTitle = String(sourceShift.title ?? "").trim().toLowerCase();
      const swapOptions = peerRows
        .map((row) => {
          const w = workerById.get(row.worker_id);
          return {
            shiftId: row.id,
            workerId: row.worker_id,
            workerName: w?.name ?? "Coworker",
            position: row.title,
            workDate: String(row.work_date).slice(0, 10),
            startTime: String(row.start_time).slice(0, 5),
            endTime: String(row.end_time).slice(0, 5),
            facilityName: row.facility_id ? facById.get(row.facility_id) ?? null : null,
            sameRole: row.title.trim().toLowerCase() === sourceTitle,
          };
        })
        .sort((a, b) => Number(b.sameRole) - Number(a.sameRole) || a.workDate.localeCompare(b.workDate));

      return NextResponse.json({ swapOptions }, { headers: { "Cache-Control": "private, no-store" } });
    }

    const [swapsRes, dropsRes, reqTimeOffRes, approvedTimeOffRes] = await Promise.all([
      workerId
        ? ctx.supabase
            .from("schedule_swap_requests")
            .select("id, requester_worker_id, target_worker_id, requester_shift_id, target_shift_id, reason, status, review_notes, created_at")
            .eq("tenant_id", tenantId)
            .or(`requester_worker_id.eq.${workerId},target_worker_id.eq.${workerId}`)
            .order("created_at", { ascending: false })
            .limit(40)
        : Promise.resolve({ data: [], error: null }),
      workerId
        ? ctx.supabase
            .from("schedule_drop_requests")
            .select("id, worker_id, shift_id, reason, status, review_notes, created_at")
            .eq("tenant_id", tenantId)
            .eq("worker_id", workerId)
            .order("created_at", { ascending: false })
            .limit(40)
        : Promise.resolve({ data: [], error: null }),
      ctx.supabase
        .from("worker_requests")
        .select("id, off_type, start_date, end_date, reason, notes, status, review_notes, created_at, all_day, start_time, end_time")
        .eq("tenant_id", tenantId)
        .eq("worker_id", ctx.applicant.id)
        .eq("request_type", "time_off")
        .order("created_at", { ascending: false })
        .limit(40)
        .then(async (res) => {
          if (res.error && /all_day|start_time|end_time|column|schema cache/i.test(res.error.message)) {
            return ctx.supabase
              .from("worker_requests")
              .select("id, off_type, start_date, end_date, reason, notes, status, review_notes, created_at")
              .eq("tenant_id", tenantId)
              .eq("worker_id", ctx.applicant.id)
              .eq("request_type", "time_off")
              .order("created_at", { ascending: false })
              .limit(40);
          }
          return res;
        }),
      ctx.supabase
        .from("worker_time_off")
        .select("id, off_type, start_date, end_date, all_day, start_time, end_time, notes, days, source_request_id")
        .eq("tenant_id", tenantId)
        .eq("worker_id", ctx.applicant.id)
        .order("start_date", { ascending: false })
        .limit(40),
    ]);

    return NextResponse.json(
      {
        swapRequests: !swapsRes.error || isSchedulingRelationMissing(swapsRes.error) ? (swapsRes.data ?? []) : [],
        dropRequests: !dropsRes.error || isSchedulingRelationMissing(dropsRes.error) ? (dropsRes.data ?? []) : [],
        timeOffRequests: !reqTimeOffRes.error || isSchedulingRelationMissing(reqTimeOffRes.error) ? (reqTimeOffRes.data ?? []) : [],
        approvedTimeOff:
          !approvedTimeOffRes.error || isSchedulingRelationMissing(approvedTimeOffRes.error)
            ? (approvedTimeOffRes.data ?? [])
            : [],
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("[applicant-portal/schedule/requests GET]", error);
    return NextResponse.json({ error: "Failed to load schedule requests." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireApprovedApplicant(req);
    if (ctx instanceof NextResponse) return ctx;

    const tenantId = ctx.applicant.tenant_id;
    const raw = await req.json().catch(() => null);
    const parsed = createSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid schedule request." },
        { status: 400 },
      );
    }

    const input = parsed.data;
    if (input.kind === "time_off") {
      if (input.previewOnly) {
        const preview = await previewTimeOffShiftConflicts(ctx.supabase, tenantId, {
          workerId: ctx.applicant.id,
          startDate: input.startDate,
          endDate: input.endDate,
          allDay: input.allDay,
          startTime: input.startTime ?? null,
          endTime: input.endTime ?? null,
        });
        return NextResponse.json(preview);
      }

      const trimmedNote = input.note?.trim() || null;
      const partialSummary =
        !input.allDay && input.startTime && input.endTime
          ? `Partial day: ${input.startTime}–${input.endTime}`
          : null;
      const reasonText =
        trimmedNote ||
        partialSummary ||
        `${input.offType} (${input.startDate}${input.endDate !== input.startDate ? ` to ${input.endDate}` : ""})`;

      const payloadWithPartial = {
        tenant_id: tenantId,
        worker_id: ctx.applicant.id,
        created_by: ctx.user.id,
        request_type: "time_off",
        off_type: input.offType,
        start_date: input.startDate,
        end_date: input.endDate,
        reason: reasonText,
        notes: trimmedNote ?? partialSummary,
        all_day: input.allDay,
        start_time: input.allDay ? null : (input.startTime ?? null),
        end_time: input.allDay ? null : (input.endTime ?? null),
      };

      let insertRes = await ctx.supabase
        .from("worker_requests")
        .insert(payloadWithPartial)
        .select("id, status, off_type, start_date, end_date, all_day, start_time, end_time, reason, notes, created_at")
        .single();

      if (insertRes.error && /all_day|start_time|end_time|column|schema cache/i.test(insertRes.error.message)) {
        const fallbackNotes = [partialSummary, trimmedNote].filter(Boolean).join(" · ") || null;
        insertRes = await ctx.supabase
          .from("worker_requests")
          .insert({
            tenant_id: tenantId,
            worker_id: ctx.applicant.id,
            created_by: ctx.user.id,
            request_type: "time_off",
            off_type: input.offType,
            start_date: input.startDate,
            end_date: input.endDate,
            reason: reasonText,
            notes: fallbackNotes,
          })
          .select("id, status, off_type, start_date, end_date, reason, notes, created_at")
          .single();
      }
      if (insertRes.error) throw insertRes.error;
      return NextResponse.json({ request: insertRes.data }, { status: 201 });
    }

    const workerId = await resolveEmploymentWorkerId(ctx.supabase, tenantId, ctx.applicant.id);
    if (!workerId) {
      return NextResponse.json({ error: "No employment record is linked to this account." }, { status: 404 });
    }

    if (input.kind === "drop") {
      const { data: shiftRow, error: shiftErr } = await ctx.supabase
        .from("employee_schedule_shifts")
        .select("id, worker_id, status, is_published")
        .eq("tenant_id", tenantId)
        .eq("id", input.shiftId)
        .maybeSingle();
      if (shiftErr) throw shiftErr;
      if (!shiftRow || shiftRow.worker_id !== workerId || !shiftRow.is_published) {
        return NextResponse.json({ error: "Assigned published shift not found." }, { status: 404 });
      }
      if (shiftRow.status === "callout") {
        return NextResponse.json({ error: "Cannot drop a shift that was already called out." }, { status: 400 });
      }

      const { data: existingPending } = await ctx.supabase
        .from("schedule_drop_requests")
        .select("id")
        .eq("tenant_id", tenantId)
        .eq("worker_id", workerId)
        .eq("shift_id", input.shiftId)
        .eq("status", "pending")
        .maybeSingle();
      if (existingPending?.id) {
        return NextResponse.json({ error: "A pending drop request already exists for this shift." }, { status: 409 });
      }

      const { data, error } = await ctx.supabase
        .from("schedule_drop_requests")
        .insert({
          tenant_id: tenantId,
          worker_id: workerId,
          shift_id: input.shiftId,
          reason: input.reason,
        })
        .select("id, shift_id, reason, status, created_at")
        .single();
      if (error) throw error;
      return NextResponse.json({ dropRequest: data }, { status: 201 });
    }

    // kind === "swap"
    if (input.targetWorkerId === workerId || input.targetShiftId === input.shiftId) {
      return NextResponse.json({ error: "Choose another coworker's shift to swap with." }, { status: 400 });
    }

    const { data: shifts, error: shiftsErr } = await ctx.supabase
      .from("employee_schedule_shifts")
      .select("id, worker_id, status, is_published")
      .eq("tenant_id", tenantId)
      .in("id", [input.shiftId, input.targetShiftId]);
    if (shiftsErr) throw shiftsErr;

    const myShift = (shifts ?? []).find((s) => s.id === input.shiftId);
    const peerShift = (shifts ?? []).find((s) => s.id === input.targetShiftId);
    if (!myShift || myShift.worker_id !== workerId || !myShift.is_published || myShift.status === "callout") {
      return NextResponse.json({ error: "Your shift is not eligible for a swap." }, { status: 400 });
    }
    if (!peerShift || peerShift.worker_id !== input.targetWorkerId || !peerShift.is_published || peerShift.status === "callout") {
      return NextResponse.json({ error: "Target coworker shift is no longer available." }, { status: 400 });
    }

    const { data: existingSwap } = await ctx.supabase
      .from("schedule_swap_requests")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("requester_worker_id", workerId)
      .eq("requester_shift_id", input.shiftId)
      .eq("status", "pending")
      .maybeSingle();
    if (existingSwap?.id) {
      return NextResponse.json({ error: "A pending swap request already exists for this shift." }, { status: 409 });
    }

    const { data, error } = await ctx.supabase
      .from("schedule_swap_requests")
      .insert({
        tenant_id: tenantId,
        requester_worker_id: workerId,
        target_worker_id: input.targetWorkerId,
        requester_shift_id: input.shiftId,
        target_shift_id: input.targetShiftId,
        reason: input.reason,
      })
      .select("id, requester_shift_id, target_worker_id, target_shift_id, reason, status, created_at")
      .single();
    if (error) throw error;
    return NextResponse.json({ swapRequest: data }, { status: 201 });
  } catch (error) {
    console.error("[applicant-portal/schedule/requests POST]", error);
    return NextResponse.json({ error: "Failed to submit schedule request." }, { status: 500 });
  }
}
