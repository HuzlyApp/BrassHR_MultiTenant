import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import {
  approveAllPendingShiftClaims,
  listPendingShiftClaims,
} from "@/lib/scheduling/open-shifts-service";

export const runtime = "nodejs";

export async function GET() {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") return NextResponse.json({ claims: [] });

    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

    const claims = await listPendingShiftClaims(supabase, scope.tenantId);
    return NextResponse.json({ claims });
  } catch (error) {
    console.error("[admin/scheduling/claims GET]", error);
    return NextResponse.json({ error: "Failed to load shift claims." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant first." }, { status: 400 });
    }
    const body = (await req.json().catch(() => ({}))) as { action?: string };
    if (body.action !== "approve_all") {
      return NextResponse.json({ error: "Invalid claims action." }, { status: 400 });
    }
    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

    const result = await approveAllPendingShiftClaims(supabase, scope.tenantId, auth.userId);
    return NextResponse.json(result);
  } catch (error) {
    console.error("[admin/scheduling/claims POST]", error);
    return NextResponse.json({ error: "Failed to approve claims." }, { status: 500 });
  }
}
