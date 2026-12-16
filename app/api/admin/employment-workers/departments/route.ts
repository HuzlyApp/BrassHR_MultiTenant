import { NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantId } from "@/lib/jobs/tenant";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

import { resolveExternalUserAccess } from "@/lib/auth/external-users";

export const runtime = "nodejs";

/** Directory filter options use People view permission, not department-management permission. */
export async function GET() {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;
  const db = createServiceRoleClient();
  if (!db) return NextResponse.json({ error: "Directory unavailable" }, { status: 503 });
  try {
    const tenantId = await resolveStaffTenantId(db, auth);
    if (!tenantId) return NextResponse.json({ error: "Select a company first." }, { status: 400 });
    const access = await resolveExternalUserAccess(db, tenantId, auth.userId);
    if (access.isExternal) return NextResponse.json({ departments: [] });
    const { data, error } = await db.from("departments").select("id, name")
      .eq("tenant_id", tenantId).eq("is_active", true).order("name");
    if (error) throw error;
    return NextResponse.json({ departments: data ?? [] });
  } catch (error) {
    console.error("[employment-workers/departments]", error);
    return NextResponse.json({ error: "Could not load department filters." }, { status: 500 });
  }
}
