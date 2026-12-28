import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { loadPublishReview } from "@/lib/scheduling/schedule-publish";
import { resolveScheduleManagerScope } from "@/lib/scheduling/schedule-manager-scope";

export const runtime = "nodejs";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ changes: [], locations: [], departments: [], days: [] });
    }
    const start = req.nextUrl.searchParams.get("start")?.trim() ?? "";
    const end = req.nextUrl.searchParams.get("end")?.trim() ?? "";
    if (!DATE_RE.test(start) || !DATE_RE.test(end) || start > end) {
      return NextResponse.json({ error: "Valid start and end dates are required." }, { status: 400 });
    }
    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    const review = await loadPublishReview(
      supabase,
      scope.tenantId,
      start,
      end,
      managerScope.isScoped ? managerScope.facilityIds : null,
    );
    return NextResponse.json(review);
  } catch (error) {
    console.error("[admin/scheduling/changes GET]", error);
    return NextResponse.json({ error: "Failed to load unpublished changes." }, { status: 500 });
  }
}
