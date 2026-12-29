import { NextResponse } from "next/server";
import { getCachedStaffApiSession } from "@/lib/auth/cached-staff-auth";
import FacilitiesPageClient from "./FacilitiesPageClient";
import FacilityManagerFacilities from "./FacilityManagerFacilities";

export default async function FacilitiesPage() {
  const auth = await getCachedStaffApiSession();
  if (!(auth instanceof NextResponse) && ["client_portal", "client_admin"].includes(auth.role) && !auth.godAdmin) return <FacilityManagerFacilities clientOnly />;
  if (!(auth instanceof NextResponse) && auth.role === "facility_manager" && !auth.godAdmin) {
    return <FacilityManagerFacilities />;
  }
  return <FacilitiesPageClient />;
}
