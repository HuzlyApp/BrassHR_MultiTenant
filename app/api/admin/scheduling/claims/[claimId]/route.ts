import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { EmployeeScheduleConflictError } from "@/lib/scheduling/employee-schedule";
import { reviewShiftClaim } from "@/lib/scheduling/open-shifts-service";
import { assertShiftIdsInScope, resolveScheduleManagerScope } from "@/lib/scheduling/schedule-manager-scope";
import { SchedulingError } from "@/lib/scheduling/v1-contract";
import { parseRequiredUuid } from "@/lib/validation/uuid";

export const runtime = "nodejs";

async function handleReview(
  req: NextRequest,
  context: { params: Promise<{ claimId: string }> },
) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant first." }, { status: 400 });
    }
    const { claimId } = await context.params;
    const parsedId = parseRequiredUuid(claimId, "claim id");
    if (!parsedId.ok) {
      return NextResponse.json({ error: parsedId.error }, { status: 400 });
    }

    const body = (await req.json().catch(() => ({}))) as {
      decision?: string;
      note?: string;
    };
    const decision = body.decision?.trim();
    if (decision !== "approved" && decision !== "declined") {
      return NextResponse.json({ error: "Decision must be approved or declined." }, { status: 400 });
    }

    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    if (managerScope.isScoped) {
      const { data: claimRow } = await supabase
        .from("schedule_shift_claims")
        .select("shift_id")
        .eq("tenant_id", scope.tenantId)
        .eq("id", parsedId.value)
        .maybeSingle();
      const shiftId = (claimRow as { shift_id?: string | null } | null)?.shift_id;
      if (!shiftId) {
        throw new SchedulingError("This claim is outside your assigned scope.", "FORBIDDEN", 403);
      }
      await assertShiftIdsInScope(supabase, scope.tenantId, managerScope, [String(shiftId)]);
    }

    const result = await reviewShiftClaim(
      supabase,
      scope.tenantId,
      auth.userId,
      parsedId.value,
      decision,
      body.note ?? null,
    );
    return NextResponse.json(result);
  } catch (error) {
    console.error("[admin/scheduling/claims/[claimId]]", error);
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    if (error instanceof EmployeeScheduleConflictError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Failed to review shift claim.";
    const status = /not found|already|assigned|not migrated/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: status === 400 ? message : "Failed to review shift claim." }, { status });
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ claimId: string }> },
) {
  return handleReview(req, context);
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ claimId: string }> },
) {
  return handleReview(req, context);
}
