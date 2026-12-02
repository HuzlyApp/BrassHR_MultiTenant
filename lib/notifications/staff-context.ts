import "server-only";
import { NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveEffectiveAdminTenantId } from "@/lib/email-templates/resolve-effective-tenant";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
export async function notificationContext() {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;
  const db = createServiceRoleClient();
  if (!db)
    return NextResponse.json(
      { error: "Supabase not configured" },
      { status: 503 },
    );
  const tenantId = await resolveEffectiveAdminTenantId(db, auth);
  if (!tenantId)
    return NextResponse.json(
      { error: "Tenant scope required" },
      { status: 403 },
    );
  return { db, tenantId, userId: auth.userId };
}
