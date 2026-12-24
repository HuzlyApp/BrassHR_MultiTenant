import { NextResponse } from "next/server";
import { ResourceNotFound } from "@/app/admin_recruiter/components/ResourceNotFound";
import { getCachedStaffApiSession } from "@/lib/auth/cached-staff-auth";
import ClientRequestsPageClient from "./ClientRequestsPageClient";

export default async function ClientRequestsPage() {
  const auth = await getCachedStaffApiSession();
  if (
    !(auth instanceof NextResponse) &&
    !auth.godAdmin &&
    (auth.role === "client_portal" || auth.role === "facility_manager")
  ) {
    return (
      <ResourceNotFound
        resource="Client requests"
        href="/admin_recruiter/clients"
        listLabel="Clients"
      />
    );
  }

  return <ClientRequestsPageClient />;
}
