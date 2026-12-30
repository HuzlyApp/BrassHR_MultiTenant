import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseAppRole } from "@/lib/auth/app-role";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import {
  loadTenantSchedulingRules,
  saveTenantSchedulingRules,
} from "@/lib/scheduling/scheduling-rules";

export const runtime = "nodejs";

const updateRulesSchema = z
  .object({
    availabilityFeedsAutoFill: z.boolean().optional(),
    requireApprovedCredentials: z.boolean().optional(),
    availabilityChangesImmediate: z.boolean().optional(),
    maxHoursPerWeekDefault: z.number().int().min(8).max(80).optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.availabilityFeedsAutoFill !== undefined ||
      v.requireApprovedCredentials !== undefined ||
      v.availabilityChangesImmediate !== undefined ||
      v.maxHoursPerWeekDefault !== undefined,
    "Provide at least one scheduling rule to update.",
  );

function canManageSchedulingRules(auth: { godAdmin?: boolean; role?: string | null }): boolean {
  if (auth.godAdmin) return true;
  return parseAppRole(auth.role) === "admin";
}

export async function GET() {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;

    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant first." }, { status: 400 });
    }

    const supabase = createServiceRoleClient();
    if (!supabase) {
      return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    }

    const rules = await loadTenantSchedulingRules(supabase, scope.tenantId);
    return NextResponse.json({
      canManage: canManageSchedulingRules(auth),
      rules,
    });
  } catch (error) {
    console.error("[admin/scheduling/rules GET]", error);
    return NextResponse.json({ error: "Failed to load scheduling rules." }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;

    if (!canManageSchedulingRules(auth)) {
      return NextResponse.json(
        { error: "Only Admins can update scheduling rules.", code: "FORBIDDEN" },
        { status: 403 },
      );
    }

    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant first." }, { status: 400 });
    }

    const raw = await req.json().catch(() => null);
    const parsed = updateRulesSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid scheduling rules payload." },
        { status: 400 },
      );
    }

    const supabase = createServiceRoleClient();
    if (!supabase) {
      return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    }

    const rules = await saveTenantSchedulingRules(supabase, scope.tenantId, parsed.data);
    return NextResponse.json({ ok: true, rules });
  } catch (error) {
    console.error("[admin/scheduling/rules PATCH]", error);
    const message = error instanceof Error ? error.message : "Failed to save scheduling rules.";
    const status = /not migrated/i.test(message) ? 503 : 500;
    return NextResponse.json(
      { error: status === 503 ? message : "Failed to save scheduling rules." },
      { status },
    );
  }
}
