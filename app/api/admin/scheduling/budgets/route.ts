import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { saveFacilityWeeklyBudget } from "@/lib/scheduling/schedule-admin-service";
import { assertFacilityInScope, resolveScheduleManagerScope } from "@/lib/scheduling/schedule-manager-scope";
import { SchedulingError } from "@/lib/scheduling/v1-contract";
import { parseRequiredUuid } from "@/lib/validation/uuid";

export const runtime = "nodejs";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function PUT(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant before saving a budget." }, { status: 400 });
    }
    const body = (await req.json().catch(() => ({}))) as {
      facilityId?: string;
      weekStart?: string;
      amount?: number;
      timezone?: string;
    };
    const facilityId = parseRequiredUuid(body.facilityId ?? "", "facilityId");
    if (!facilityId.ok) return NextResponse.json({ error: facilityId.error }, { status: 400 });
    const weekStart = body.weekStart?.trim() ?? "";
    if (!DATE_RE.test(weekStart)) return NextResponse.json({ error: "A valid week start is required." }, { status: 400 });
    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    assertFacilityInScope(managerScope, facilityId.value);
    const saved = await saveFacilityWeeklyBudget(supabase, scope.tenantId, {
      facilityId: facilityId.value,
      weekStart,
      amount: Number(body.amount),
      timezone: body.timezone,
    });
    return NextResponse.json(saved);
  } catch (error) {
    console.error("[admin/scheduling/budgets PUT]", error);
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Failed to save budget.";
    const status = /not found|required|must|valid/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: status === 400 ? message : "Failed to save budget." }, { status });
  }
}
