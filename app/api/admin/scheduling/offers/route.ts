import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { createShiftOffers } from "@/lib/scheduling/open-shifts-service";
import { isSchedulingRelationMissing } from "@/lib/scheduling/eligibility-service";
import { parseRequiredUuid } from "@/lib/validation/uuid";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant first." }, { status: 400 });
    }

    const body = (await req.json().catch(() => ({}))) as {
      shiftId?: string;
      mode?: "top_3" | "team" | "direct";
      workerIds?: string[];
      message?: string | null;
      expiresInHours?: number;
    };
    const parsedShiftId = parseRequiredUuid(body.shiftId ?? "", "shift id");
    if (!parsedShiftId.ok) {
      return NextResponse.json({ error: parsedShiftId.error }, { status: 400 });
    }

    const mode = body.mode === "team" || body.mode === "direct" ? body.mode : "top_3";
    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

    const result = await createShiftOffers(supabase, scope.tenantId, auth.userId, {
      shiftId: parsedShiftId.value,
      mode,
      workerIds: Array.isArray(body.workerIds) ? body.workerIds : undefined,
      message: body.message ?? null,
      expiresInHours: body.expiresInHours,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    console.error("[admin/scheduling/offers POST]", error);
    const message = error instanceof Error ? error.message : "Failed to send shift offers.";
    const status = /not found|no eligible|not migrated/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: status === 400 ? message : "Failed to send shift offers." }, { status });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant first." }, { status: 400 });
    }

    const body = (await req.json().catch(() => ({}))) as { shiftId?: string };
    const parsedShiftId = parseRequiredUuid(body.shiftId ?? "", "shift id");
    if (!parsedShiftId.ok) {
      return NextResponse.json({ error: parsedShiftId.error }, { status: 400 });
    }

    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

    const { error } = await supabase
      .from("schedule_shift_offers")
      .update({ status: "withdrawn" })
      .eq("tenant_id", scope.tenantId)
      .eq("shift_id", parsedShiftId.value)
      .eq("status", "sent");
    if (error && !isSchedulingRelationMissing(error)) throw error;

    await supabase
      .from("employee_schedule_shifts")
      .update({ status: "open", is_dirty: true, is_published: false })
      .eq("tenant_id", scope.tenantId)
      .eq("id", parsedShiftId.value)
      .eq("status", "offered");

    return NextResponse.json({ withdrawn: true });
  } catch (error) {
    console.error("[admin/scheduling/offers DELETE]", error);
    return NextResponse.json({ error: "Failed to withdraw offers." }, { status: 500 });
  }
}
