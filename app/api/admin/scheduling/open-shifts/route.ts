import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import {
  notifyEligibleForOpenShift,
  postOrUpdateOpenShift,
  previewEligibleWorkersForShift,
  transitionOpenShiftState,
} from "@/lib/scheduling/open-shifts-service";
import { parseRequiredUuid } from "@/lib/validation/uuid";
import { assertShiftIdsInScope, resolveScheduleManagerScope } from "@/lib/scheduling/schedule-manager-scope";
import { SchedulingError } from "@/lib/scheduling/v1-contract";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant first." }, { status: 400 });
    }
    const action = req.nextUrl.searchParams.get("action");
    const shiftIdParam = req.nextUrl.searchParams.get("shiftId") ?? "";
    const parsedShiftId = parseRequiredUuid(shiftIdParam, "shift id");
    if (!parsedShiftId.ok) {
      return NextResponse.json({ error: parsedShiftId.error }, { status: 400 });
    }

    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    await assertShiftIdsInScope(supabase, scope.tenantId, managerScope, [parsedShiftId.value]);

    if (action === "preview" || !action) {
      const preview = await previewEligibleWorkersForShift(supabase, scope.tenantId, parsedShiftId.value);
      return NextResponse.json(preview);
    }
    return NextResponse.json({ error: "Unsupported action." }, { status: 400 });
  } catch (error) {
    console.error("[admin/scheduling/open-shifts GET]", error);
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Failed to load open shift details.";
    return NextResponse.json({ error: /not found/i.test(message) ? message : "Failed to load open shift details." }, {
      status: /not found/i.test(message) ? 404 : 500,
    });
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

    const body = (await req.json().catch(() => ({}))) as {
      action?: string;
      shiftId?: string;
      shiftIds?: string[];
      pickupRule?: "auto_confirm" | "approval";
      incentiveAmount?: number | null;
      incentiveLabel?: string | null;
      claimDeadline?: string | null;
      notes?: string | null;
      workerIds?: string[];
    };

    const action = (body.action ?? "post").trim();
    const ids = Array.isArray(body.shiftIds) && body.shiftIds.length > 0
      ? body.shiftIds
      : body.shiftId
        ? [body.shiftId]
        : [];

    if (ids.length === 0) {
      return NextResponse.json({ error: "Shift id is required." }, { status: 400 });
    }

    for (const id of ids) {
      const check = parseRequiredUuid(id, "shift id");
      if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });
    }

    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    await assertShiftIdsInScope(supabase, scope.tenantId, managerScope, ids);

    if (action === "post" || action === "draft") {
      const results = [];
      for (const shiftId of ids) {
        const meta = await postOrUpdateOpenShift(supabase, scope.tenantId, auth.userId, {
          shiftId,
          pickupRule: body.pickupRule,
          incentiveAmount: body.incentiveAmount ?? null,
          incentiveLabel: body.incentiveLabel ?? null,
          claimDeadline: body.claimDeadline ?? null,
          state: action === "draft" ? "draft" : "posted",
          notes: body.notes ?? null,
        });
        results.push(meta);
      }
      return NextResponse.json({ openShifts: results, openShift: results[0] ?? null });
    }

    if (action === "notify") {
      const results = [];
      let totalNotified = 0;
      for (const shiftId of ids) {
        const res = await notifyEligibleForOpenShift(
          supabase,
          scope.tenantId,
          auth.userId,
          shiftId,
          Array.isArray(body.workerIds) ? body.workerIds : undefined,
        );
        results.push(res.openShift);
        totalNotified += res.notifiedCount;
      }
      return NextResponse.json({
        notifiedCount: totalNotified,
        openShifts: results,
        openShift: results[0] ?? null,
      });
    }

    if (action === "close" || action === "reopen" || action === "expire") {
      const results = [];
      for (const shiftId of ids) {
        const meta = await transitionOpenShiftState(supabase, scope.tenantId, shiftId, action);
        if (meta) results.push(meta);
      }
      return NextResponse.json({ openShifts: results, openShift: results[0] ?? null });
    }

    return NextResponse.json({ error: "Unsupported open shift action." }, { status: 400 });
  } catch (error) {
    console.error("[admin/scheduling/open-shifts POST]", error);
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Failed to update open shift.";
    const status = /not found|not migrated|required/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: status === 400 ? message : "Failed to update open shift." }, { status });
  }
}
