import { notFound, redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { getCachedStaffApiSession } from "@/lib/auth/cached-staff-auth";
import { isClientPortalView } from "@/lib/facilities/client-portal-nav";
import { loadClientPortalInitialData } from "@/lib/facilities/client-portal.server";
import ClientPortalView from "@/app/admin_recruiter/facilities/ClientPortalView";
import ClientTimeView from "@/app/admin_recruiter/facilities/ClientTimeView";
import { isClientTimeView } from "@/lib/facilities/client-time-contract";

export default async function ClientPortalPage({ params }: { params: Promise<{ view: string }> }) {
  const { view } = await params;
  const auth = await getCachedStaffApiSession();
  if (isClientTimeView(view) && !(auth instanceof NextResponse) && ["client_portal", "client_admin", "facility_manager"].includes(auth.role)) return <ClientTimeView key={view} view={view} />;
  if (!isClientPortalView(view) || auth instanceof NextResponse || !["client_portal", "client_admin"].includes(auth.role)) notFound();
  if (view === "candidates" || view === "assignments") redirect("/admin_recruiter/clients/portal/people" + (view === "assignments" ? "?view=existing-staff" : ""));
  const initial = await loadClientPortalInitialData(auth, view);
  return <ClientPortalView key={view} view={view} {...initial} />;
}
