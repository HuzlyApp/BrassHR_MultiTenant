import { NextRequest, NextResponse } from "next/server";
import { getCachedStaffApiSession, getCachedStaffTenantScope } from "@/lib/auth/cached-staff-auth";
import { loadDashboardOverviewData, parseDashboardDate } from "@/lib/dashboard/overview-data";
import { createPerfTimer, logPerf } from "@/lib/perf";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const routeTimer = createPerfTimer();
  try {
    const auth = await getCachedStaffApiSession();
    if (auth instanceof NextResponse) return auth;

    const scope = await getCachedStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant before viewing the dashboard." }, { status: 400 });
    }

    const selectedDate = parseDashboardDate(req.nextUrl.searchParams.get("date"));
    const payload = await loadDashboardOverviewData(scope.tenantId, selectedDate, auth.userId, auth.role, auth.godAdmin);

    logPerf("GET /api/admin/dashboard-overview", {
      totalMs: routeTimer.elapsedMs(),
      tenantId: scope.tenantId,
      date: selectedDate,
    });
    return NextResponse.json(payload);
  } catch (err) {
    console.error("[admin/dashboard-overview:get]", err);
    const message = err instanceof Error ? err.message : "Unexpected error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

