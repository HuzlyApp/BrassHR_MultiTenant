import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantId } from "@/lib/jobs/tenant";
import { JobValidationError } from "@/lib/jobs/types";
import { prepareAdminCandidateUpload } from "@/lib/resume/admin-candidate-upload";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

export async function POST(req: NextRequest) {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;
  const limited = await enforceRateLimit(req, {
    namespace: "admin-candidate-upload", key: auth.userId, limit: 400, windowMs: 3600000,
  });
  if (limited) return limited;
  const supabase = createServiceRoleClient();
  if (!supabase) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  try {
    const tenantId = await resolveStaffTenantId(supabase, auth);
    if (!tenantId) return NextResponse.json({ error: "No tenant selected" }, { status: 400 });
    const body = await req.json().catch(() => null);
    const signed = await prepareAdminCandidateUpload(supabase, tenantId, auth.userId, {
      name: typeof body?.fileName === "string" ? body.fileName : "",
      type: typeof body?.contentType === "string" ? body.contentType : "",
      size: Number(body?.fileSizeBytes),
    });
    return NextResponse.json(signed, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof JobValidationError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[admin-candidate-upload]", error);
    return NextResponse.json({ error: "Could not start resume upload. Please retry." }, { status: 500 });
  }
}
