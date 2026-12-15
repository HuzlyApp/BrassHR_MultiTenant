import { notFound } from "next/navigation";
import { NextResponse } from "next/server";
import { getCachedStaffApiSession } from "@/lib/auth/cached-staff-auth";
import { isClientPortalView } from "@/lib/facilities/client-portal-nav";
import { loadClientPortalInitialData } from "@/lib/facilities/client-portal.server";
import ClientPortalView from "@/app/admin_recruiter/facilities/ClientPortalView";

export default async function ClientPortalPage({ params }: { params: Promise<{ view: string }> }) {
  const { view } = await params;
  const auth = await getCachedStaffApiSession();
  if (!isClientPortalView(view) || auth instanceof NextResponse || auth.role !== "client_portal") notFound();
  const initial = await loadClientPortalInitialData(auth, view);
  return <ClientPortalView key={view} view={view} {...initial} />;
}
