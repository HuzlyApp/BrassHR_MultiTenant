import { NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveEffectiveAdminTenantId } from "@/lib/email-templates/resolve-effective-tenant";
import { facilityWorkspaceRequest } from "@/lib/facilities/workspace-api";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { requireStaffingEdition } from "@/lib/tenant/smb-gating";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(request: Request) {
  const auth = await requireStaffApiSession(request);
  if (auth instanceof NextResponse) return auth;
  const sb = createServiceRoleClient();
  if (sb) {
    const tenantId = await resolveEffectiveAdminTenantId(sb, auth);
    if (tenantId) {
      const editionDenied = await requireStaffingEdition(sb, tenantId);
      if (editionDenied) return editionDenied;
    }
  }
  return facilityWorkspaceRequest(request, {});
}

export { handle as GET, handle as POST, handle as DELETE };
