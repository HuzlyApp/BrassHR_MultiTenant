import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import {
  createAdminTimeOff,
  previewTimeOffShiftConflicts,
} from "@/lib/scheduling/time-off-service";
import {
  assertWorkerInScheduleScope,
  resolveScheduleManagerScope,
} from "@/lib/scheduling/schedule-manager-scope";
import { OFF_TYPES, SchedulingError } from "@/lib/scheduling/v1-contract";

export const runtime = "nodejs";

const CLOCK_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

const timeOffCreateSchema = z
  .object({
    workerId: z.uuid(),
    offType: z.enum(OFF_TYPES),
    startDate: z.iso.date(),
    endDate: z.iso.date(),
    allDay: z.boolean().default(true),
    startTime: z.string().regex(CLOCK_RE, "Invalid start time").nullable().optional(),
    endTime: z.string().regex(CLOCK_RE, "Invalid end time").nullable().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
    facilityId: z.uuid().nullable().optional(),
  })
  .strict()
  .refine((v) => v.endDate >= v.startDate, "End date must be on or after start date.")
  .refine(
    (v) => Date.parse(v.endDate) - Date.parse(v.startDate) <= 366 * 86_400_000,
    "Time off span cannot exceed 366 days.",
  )
  .refine(
    (v) => v.allDay || (Boolean(v.startTime) && Boolean(v.endTime) && String(v.endTime) > String(v.startTime)),
    "End time must be after start time when All day is unchecked.",
  );

const timeOffConflictQuerySchema = z
  .object({
    workerId: z.uuid(),
    startDate: z.iso.date(),
    endDate: z.iso.date(),
    allDay: z
      .enum(["true", "false"])
      .optional()
      .transform((val) => val !== "false"),
    startTime: z.string().regex(CLOCK_RE).optional(),
    endTime: z.string().regex(CLOCK_RE).optional(),
  })
  .refine((v) => v.endDate >= v.startDate, "End date must be on or after start date.");

export async function GET(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;

    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ conflictCount: 0, shifts: [] });
    }

    const parsed = timeOffConflictQuerySchema.safeParse(
      Object.fromEntries(req.nextUrl.searchParams.entries()),
    );
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid time-off parameters." },
        { status: 400 },
      );
    }

    const supabase = createServiceRoleClient();
    if (!supabase) {
      return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    }

    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    await assertWorkerInScheduleScope(supabase, scope.tenantId, managerScope, parsed.data.workerId, {
      requirePositiveMatch: true,
    });

    const summary = await previewTimeOffShiftConflicts(supabase, scope.tenantId, parsed.data, managerScope);
    return NextResponse.json(summary, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error("[admin/scheduling/time-off GET]", error);
    return NextResponse.json({ error: "Failed to check conflicting shifts." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;

    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant before adding time off." }, { status: 400 });
    }

    const raw = await req.json().catch(() => null);
    const parsed = timeOffCreateSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid time-off payload." },
        { status: 400 },
      );
    }

    const supabase = createServiceRoleClient();
    if (!supabase) {
      return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    }

    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    await assertWorkerInScheduleScope(supabase, scope.tenantId, managerScope, parsed.data.workerId, {
      requirePositiveMatch: true,
    });

    const result = await createAdminTimeOff(supabase, scope.tenantId, auth.userId, parsed.data, managerScope);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error("[admin/scheduling/time-off POST]", error);
    return NextResponse.json({ error: "Failed to save time off." }, { status: 500 });
  }
}
