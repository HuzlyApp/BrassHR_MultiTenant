import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { parseRequiredUuid } from "@/lib/validation/uuid";
import { loadShiftEligibility } from "@/lib/scheduling/schedule-ranking-service";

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

    const payload = await loadShiftEligibility(supabase, scope.tenantId, shiftCheck.value);
    return NextResponse.json(payload);
  } catch (error) {
    console.error("[admin/scheduling/eligibility GET]", error);
    const message = error instanceof Error ? error.message : "Failed to rank workers.";
    const status = /not found/i.test(message) ? 404 : 500;
    return NextResponse.json(
      { error: status === 404 ? "Shift not found." : "Failed to rank workers." },
      { status }
    );
  }
}
