import DashboardOverviewClient from "@/app/admin_recruiter/dashboard/overview/DashboardOverviewClient";
import { getCachedStaffTenantScope, getCachedStaffApiSession } from "@/lib/auth/cached-staff-auth";
import { NextResponse } from "next/server";
import { redirect } from "next/navigation";
import { loadDashboardOverviewData, parseDashboardDate } from "@/lib/dashboard/overview-data";
import { isSmbTenant } from "@/lib/tenant/smb-gating";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

export default async function AdminRecruiterHomePage() {
  const auth = await getCachedStaffApiSession();
  if (!(auth instanceof NextResponse) && ["client_portal", "client_admin"].includes(auth.role) && !auth.godAdmin) redirect("/admin_recruiter/clients");
  if (!(auth instanceof NextResponse) && auth.role === "facility_manager" && !auth.godAdmin) redirect("/admin_recruiter/facilities");
  let initialData = null;
  if (!(auth instanceof NextResponse)) {
    try {
      const scope = await getCachedStaffTenantScope(auth.authUser);
      const supabase = createServiceRoleClient();
      if (scope.mode === "scoped" && supabase && !(await isSmbTenant(supabase, scope.tenantId))) {
        initialData = await loadDashboardOverviewData(scope.tenantId, parseDashboardDate(null), auth.userId, auth.role, auth.godAdmin);
      }
    } catch (error) {
      console.warn("[admin/home] dashboard seed unavailable", error);
    }
  }
  return <DashboardOverviewClient initialData={initialData} />;
}
