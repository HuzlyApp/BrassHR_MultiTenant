import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import {
  applyDemandImport,
  DEFAULT_DEMAND_END_TIME,
  DEFAULT_DEMAND_START_TIME,
  DEFAULT_DEMAND_UNITS_PER_PERSON,
} from "@/lib/scheduling/demand-import";
import { resolveScheduleManagerScope } from "@/lib/scheduling/schedule-manager-scope";
import { SchedulingError } from "@/lib/scheduling/v1-contract";

export const runtime = "nodejs";

const CLOCK_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

const demandImportSchema = z
  .object({
    csv: z.string().trim().min(1, "Paste at least one CSV row before applying demand.").max(50_000),
    unitsPerPerson: z.number().int().min(1).max(500).default(DEFAULT_DEMAND_UNITS_PER_PERSON),
    startTime: z.string().regex(CLOCK_RE, "Start time must be HH:MM.").default(DEFAULT_DEMAND_START_TIME),
    endTime: z.string().regex(CLOCK_RE, "End time must be HH:MM.").default(DEFAULT_DEMAND_END_TIME),
    defaultPosition: z.string().trim().max(120).nullable().optional(),
  })
  .strict()
  .refine((v) => v.startTime !== v.endTime, "Start and end times must be different.");

export async function POST(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;

    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant before importing demand." }, { status: 400 });
    }

    const raw = await req.json().catch(() => null);
    const parsed = demandImportSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid demand import payload." },
        { status: 400 },
      );
    }

    const supabase = createServiceRoleClient();
    if (!supabase) {
      return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    }

    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    const result = await applyDemandImport(supabase, scope.tenantId, auth.userId, parsed.data, managerScope);

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error("[admin/scheduling/demand-import POST]", error);
    return NextResponse.json({ error: "Failed to import demand." }, { status: 500 });
  }
}
