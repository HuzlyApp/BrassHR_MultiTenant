import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { saveWorkerAvailability } from "@/lib/scheduling/schedule-admin-service";
import { parseRequiredUuid } from "@/lib/validation/uuid";
import type { ScheduleAvailabilityDay } from "@/lib/scheduling/employee-schedule";

export const runtime = "nodejs";

export async function PUT(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant before saving availability." }, { status: 400 });
    }
    const body = (await req.json().catch(() => ({}))) as {
      workerId?: string;
      maxHoursPerWeek?: number;
      days?: ScheduleAvailabilityDay[];
      unavailableDates?: string[];
    };
    const workerId = parseRequiredUuid(body.workerId ?? "", "workerId");
    if (!workerId.ok) return NextResponse.json({ error: workerId.error }, { status: 400 });
    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    const saved = await saveWorkerAvailability(supabase, scope.tenantId, {
      workerId: workerId.value,
      maxHoursPerWeek: Number(body.maxHoursPerWeek ?? 40),
      days: Array.isArray(body.days) ? body.days : [],
      unavailableDates: Array.isArray(body.unavailableDates) ? body.unavailableDates : undefined,
    });
    return NextResponse.json(saved);
  } catch (error) {
    console.error("[admin/scheduling/availability PUT]", error);
    const message = error instanceof Error ? error.message : "Failed to save availability.";
    const status = /not found|required|must/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: status === 400 ? message : "Failed to save availability." }, { status });
  }
}
