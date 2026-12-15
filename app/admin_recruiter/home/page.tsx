import DashboardOverviewClient from "@/app/admin_recruiter/dashboard/overview/DashboardOverviewClient";
import { getCachedStaffApiSession } from "@/lib/auth/cached-staff-auth";
import { NextResponse } from "next/server";
import { redirect } from "next/navigation";

export default async function AdminRecruiterHomePage() {
  const auth = await getCachedStaffApiSession();
  if (!(auth instanceof NextResponse) && auth.role === "client_portal" && !auth.godAdmin) redirect("/admin_recruiter/clients");
  if (!(auth instanceof NextResponse) && auth.role === "facility_manager" && !auth.godAdmin) redirect("/admin_recruiter/facilities");
  return <DashboardOverviewClient />;
}
