import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { requireUserManagement } from "@/lib/auth/user-management";
import { resolveEffectiveAdminTenantId } from "@/lib/email-templates/resolve-effective-tenant";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { createClientPortalLogin, staffDirectoryErrorResponse } from "@/lib/admin/staff-directory";
import { enforceRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { requireStaffingEdition } from "@/lib/tenant/smb-gating";

export const runtime = "nodejs";
export async function POST(request: Request, context: { params: Promise<{ clientId: string }> }) {
  const auth = await requireStaffApiSession(request);
  if (auth instanceof NextResponse) return auth;
  const denied = await requireUserManagement(auth, "edit");
  if (denied) return denied;
  const limited = await enforceRateLimit(request, { namespace: "client-login-create", key: `${auth.userId}:${getClientIp(request)}`, limit: 8, windowMs: 15 * 60 * 1000, failClosed: true });
  if (limited) return limited;
  const sb = createServiceRoleClient();
  if (!sb) return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  try {
    const tenantId = await resolveEffectiveAdminTenantId(sb, auth);
    if (!tenantId) return NextResponse.json({ error: "No authorized tenant" }, { status: 403 });
    const editionDenied = await requireStaffingEdition(sb, tenantId);
    if (editionDenied) return editionDenied;
    const { clientId } = await context.params;
    if (!z.string().uuid().safeParse(clientId).success) return NextResponse.json({ error: "Invalid client" }, { status: 400 });
    await createClientPortalLogin(sb, { tenantId, clientId, actor: { userId: auth.userId, email: auth.email }, input: await request.json().catch(() => null) });
    return NextResponse.json({ ok: true }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const mapped = staffDirectoryErrorResponse(error);
    return NextResponse.json({ error: mapped.status === 500 ? "Could not create client login" : mapped.error }, { status: mapped.status });
  }
}