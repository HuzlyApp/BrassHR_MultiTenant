import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { loadEmploymentWorkerDirectory } from "@/lib/admin/load-employment-worker-directory";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ error: "Supabase service role not configured" }, { status: 503 });
    return await loadEmploymentWorkerDirectory(req, auth, db);
  } catch (error) {
    console.error("[admin/employment-workers]", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to load workers" }, { status: 500 });
  }
}
