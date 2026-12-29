import { NextResponse } from "next/server";
import { getCachedStaffApiSession } from "@/lib/auth/cached-staff-auth";
import FacilityManagerFacilities from "../facilities/FacilityManagerFacilities";
import ClientsPageClient from "./ClientsPageClient";

export default async function ClientsPage() {
  const auth = await getCachedStaffApiSession();
  if (!(auth instanceof NextResponse) && ["client_portal", "client_admin"].includes(auth.role) && !auth.godAdmin) return <FacilityManagerFacilities clientOnly />;
  return <ClientsPageClient />;
}
