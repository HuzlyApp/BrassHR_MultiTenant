import { NextRequest, NextResponse } from "next/server";
import WorkersPageClient from "./WorkersPageClient";
import { getCachedStaffApiSession } from "@/lib/auth/cached-staff-auth";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { loadEmploymentWorkerDirectory } from "@/lib/admin/load-employment-worker-directory";
import type { EmploymentWorkerRecord } from "@/lib/admin/employment-workers";

export default async function WorkersPage() {
  let initialWorkers: EmploymentWorkerRecord[] | null = null;
  try {
    const auth = await getCachedStaffApiSession();
    const db = auth instanceof NextResponse ? null : createServiceRoleClient();
    if (!(auth instanceof NextResponse) && db) {
      const response = await loadEmploymentWorkerDirectory(
        new NextRequest("https://internal.invalid/api/admin/employment-workers?directoryRole=worker&tab=all"), auth, db, true);
      if (response.ok) {
        const body = await response.json();
        if (Array.isArray(body.workers)) initialWorkers = body.workers;
      }
    }
  } catch (error) {
    console.warn("[workers] initial directory unavailable", error);
  }
  return <WorkersPageClient initialWorkers={initialWorkers} />;
}
