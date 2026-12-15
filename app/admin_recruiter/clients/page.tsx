import { NextResponse } from "next/server";
import { getCachedStaffApiSession } from "@/lib/auth/cached-staff-auth";
import FacilityManagerFacilities from "../facilities/FacilityManagerFacilities";
import ClientsPageClient from "./ClientsPageClient";

export default async function ClientsPage() {
  const auth = await getCachedStaffApiSession();
  if (!(auth instanceof NextResponse) && auth.role === "client_portal" && !auth.godAdmin) return <FacilityManagerFacilities clientOnly />;
  return <ClientsPageClient />;
}
