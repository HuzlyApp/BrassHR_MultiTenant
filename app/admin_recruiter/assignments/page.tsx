import { Suspense } from "react";
import { NextResponse } from "next/server";
import { ResourceNotFound } from "@/app/admin_recruiter/components/ResourceNotFound";
import { getCachedStaffApiSession } from "@/lib/auth/cached-staff-auth";
import AssignmentsPageClient from "./AssignmentsPageClient";

export default async function AssignmentsPage() {
  const auth = await getCachedStaffApiSession();
  if (
    !(auth instanceof NextResponse) &&
    !auth.godAdmin &&
    (auth.role === "client_portal" || auth.role === "facility_manager")
  ) {
    return (
      <ResourceNotFound
        resource="Assignments"
        href="/admin_recruiter/facilities"
        listLabel="Locations"
      />
    );
  }

  return (
    <Suspense fallback={<div className="px-6 py-8 text-sm text-[#64748B]">Loading assignments...</div>}>
      <AssignmentsPageClient />
    </Suspense>
  );
}
