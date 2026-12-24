import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import {
  keepAvailabilityAssignment,
  loadAvailabilityKeeps,
  loadWorkerAvailability,
  saveWorkerAvailability,
  type AvailabilityDateInput,
} from "@/lib/scheduling/schedule-admin-service";
import { parseRequiredUuid } from "@/lib/validation/uuid";
import type { ScheduleAvailabilityDay } from "@/lib/scheduling/employee-schedule";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant before loading availability." }, { status: 400 });
    }
    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

    const keptFor = req.nextUrl.searchParams.get("keptShiftIds");
    if (keptFor) {
      const shiftIds = keptFor
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean)
        .slice(0, 200);
      const keeps = await loadAvailabilityKeeps(supabase, scope.tenantId, shiftIds);
      return NextResponse.json({ keeps });
    }

    const workerId = parseRequiredUuid(req.nextUrl.searchParams.get("workerId") ?? "", "workerId");
    if (!workerId.ok) return NextResponse.json({ error: workerId.error }, { status: 400 });
    const availability = await loadWorkerAvailability(supabase, scope.tenantId, workerId.value);
    return NextResponse.json(availability);
  } catch (error) {
    console.error("[admin/scheduling/availability GET]", error);
    const message = error instanceof Error ? error.message : "Failed to load availability.";
    const status = /not found|required|must/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: status === 400 ? message : "Failed to load availability." }, { status });
  }
}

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
      unavailableDates?: AvailabilityDateInput[];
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

export async function POST(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant before updating availability." }, { status: 400 });
    }
    const body = (await req.json().catch(() => ({}))) as { action?: string; shiftId?: string };
    if (body.action !== "keep_assigned") {
      return NextResponse.json({ error: "Invalid availability action." }, { status: 400 });
    }
    const shiftId = parseRequiredUuid(body.shiftId ?? "", "shiftId");
    if (!shiftId.ok) return NextResponse.json({ error: shiftId.error }, { status: 400 });
    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    const saved = await keepAvailabilityAssignment(supabase, scope.tenantId, shiftId.value, auth.userId);
    return NextResponse.json(saved);
  } catch (error) {
    console.error("[admin/scheduling/availability POST]", error);
    const message = error instanceof Error ? error.message : "Failed to keep the assignment.";
    const status = /not found|required|must/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: status === 400 ? message : "Failed to keep the assignment." }, { status });
  }
}
