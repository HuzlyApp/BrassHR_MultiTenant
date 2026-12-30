import { NextResponse } from "next/server";
import { getCachedStaffApiSession, getCachedStaffTenantScope } from "@/lib/auth/cached-staff-auth";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { buildCacheKey, CACHE_TTL_SECONDS, getOrSetCache } from "@/lib/cache";
import { buildSmbDashboardPayload } from "@/lib/dashboard/smb-dashboard";
import { isSmbTenant, smbEditionDeniedResponse } from "@/lib/tenant/smb-gating";
import { createPerfTimer, logPerf } from "@/lib/perf";

export const runtime = "nodejs";

/** SMB owner dashboard. Staffing tenants use `/api/admin/dashboard-overview`. */
export async function GET() {
  const routeTimer = createPerfTimer();
  try {
    const auth = await getCachedStaffApiSession();
    if (auth instanceof NextResponse) return auth;

    const scope = await getCachedStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant before viewing the dashboard." }, { status: 400 });
    }

    const supabase = createServiceRoleClient();
    if (!supabase) throw new Error("Supabase service role not configured");

    if (!(await isSmbTenant(supabase, scope.tenantId))) {
      return smbEditionDeniedResponse("This dashboard is only available in SMB Edition.");
    }

    const cacheKey = buildCacheKey("smb_dashboard_v2", ["tenant", scope.tenantId], {
      user: auth.userId,
      role: auth.role,
      godAdmin: auth.godAdmin,
    });
    const payload = await getOrSetCache(
      cacheKey,
      () => buildSmbDashboardPayload(supabase, scope.tenantId, auth.userId, undefined, auth.role, auth.godAdmin),
      CACHE_TTL_SECONDS.dashboards
    );

    logPerf("GET /api/admin/smb-dashboard", { totalMs: routeTimer.elapsedMs(), tenantId: scope.tenantId });
    return NextResponse.json(payload);
  } catch (err) {
    console.error("[admin/smb-dashboard:get]", err);
    const message = err instanceof Error ? err.message : "Unexpected error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
