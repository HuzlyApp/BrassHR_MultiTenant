import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { parseRequiredUuid } from "@/lib/validation/uuid";
import { loadShiftEligibility } from "@/lib/scheduling/schedule-ranking-service";
import { assertShiftIdsInScope, resolveScheduleManagerScope } from "@/lib/scheduling/schedule-manager-scope";
import { SchedulingError } from "@/lib/scheduling/v1-contract";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;

    const shiftCheck = parseRequiredUuid(req.nextUrl.searchParams.get("shiftId"), "shiftId");
    if (!shiftCheck.ok) {
      return NextResponse.json({ error: shiftCheck.error }, { status: 400 });
    }

    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant before ranking workers." }, { status: 400 });
    }

    const supabase = createServiceRoleClient();
    if (!supabase) {
      return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    }

    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    await assertShiftIdsInScope(supabase, scope.tenantId, managerScope, [shiftCheck.value]);

    const payload = await loadShiftEligibility(supabase, scope.tenantId, shiftCheck.value);
    return NextResponse.json(payload);
  } catch (error) {
    console.error("[admin/scheduling/eligibility GET]", error);
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Failed to rank workers.";
    const status = /not found/i.test(message) ? 404 : 500;
    return NextResponse.json(
      { error: status === 404 ? "Shift not found." : "Failed to rank workers." },
      { status }
    );
  }
}
