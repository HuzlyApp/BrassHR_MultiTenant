import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { listSwapDropRequests, reviewDropRequest, reviewSwapRequest } from "@/lib/scheduling/schedule-admin-service";
import { resolveScheduleManagerScope } from "@/lib/scheduling/schedule-manager-scope";
import { SchedulingError } from "@/lib/scheduling/v1-contract";
import { parseRequiredUuid } from "@/lib/validation/uuid";

export const runtime = "nodejs";

export async function GET() {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") return NextResponse.json({ swaps: [], drops: [] });
    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    const data = await listSwapDropRequests(supabase, scope.tenantId, managerScope);
    return NextResponse.json(data);
  } catch (error) {
    console.error("[admin/scheduling/swap-drop GET]", error);
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to load swap and drop requests." }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant before reviewing a request." }, { status: 400 });
    }
    const body = (await req.json().catch(() => ({}))) as {
      id?: string;
      kind?: "swap" | "drop";
      decision?: "approved" | "rejected";
      notes?: string;
    };
    const id = parseRequiredUuid(body.id ?? "", "request id");
    if (!id.ok) return NextResponse.json({ error: id.error }, { status: 400 });
    if (body.kind !== "swap" && body.kind !== "drop") {
      return NextResponse.json({ error: "Request kind must be swap or drop." }, { status: 400 });
    }
    if (body.decision !== "approved" && body.decision !== "rejected") {
      return NextResponse.json({ error: "Decision must be approved or rejected." }, { status: 400 });
    }
    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    const result =
      body.kind === "swap"
        ? await reviewSwapRequest(supabase, scope.tenantId, auth.userId, id.value, body.decision, body.notes, managerScope)
        : await reviewDropRequest(supabase, scope.tenantId, auth.userId, id.value, body.decision, body.notes, managerScope);
    return NextResponse.json(result);
  } catch (error) {
    console.error("[admin/scheduling/swap-drop PATCH]", error);
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Failed to review request.";
    const status = /not found|already|missing/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: status === 400 ? message : "Failed to review request." }, { status });
  }
}
