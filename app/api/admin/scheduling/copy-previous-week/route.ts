import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { copyPreviousWeekSchedule } from "@/lib/scheduling/schedule-admin-service";
import { assertFacilityInScope, resolveScheduleManagerScope } from "@/lib/scheduling/schedule-manager-scope";
import { SchedulingError } from "@/lib/scheduling/v1-contract";

export const runtime = "nodejs";

const copyPreviousSchema = z
  .object({
    start: z.iso.date(),
    end: z.iso.date(),
    facilityIds: z.array(z.uuid()).optional(),
    departmentIds: z.array(z.uuid()).optional(),
    positions: z.array(z.string().trim().min(1).max(120)).optional(),
  })
  .strict()
  .refine((v) => v.end >= v.start, "End date must be on or after start date.");

export async function POST(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;

    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant before copying shifts." }, { status: 400 });
    }

    const raw = await req.json().catch(() => null);
    const parsed = copyPreviousSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid copy previous week payload." },
        { status: 400 },
      );
    }

    const supabase = createServiceRoleClient();
    if (!supabase) {
      return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    }

    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    for (const fid of parsed.data.facilityIds ?? []) {
      assertFacilityInScope(managerScope, fid);
    }

    const result = await copyPreviousWeekSchedule(supabase, scope.tenantId, parsed.data, managerScope);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error("[admin/scheduling/copy-previous-week POST]", error);
    return NextResponse.json({ error: "Failed to copy previous week." }, { status: 500 });
  }
}
