import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import {
  listPendingSchedulingCredentialReviews,
  reviewSchedulingCredential,
} from "@/lib/scheduling/credential-review-queue";
import { resolveScheduleManagerScope } from "@/lib/scheduling/schedule-manager-scope";
import { SchedulingError } from "@/lib/scheduling/v1-contract";

export const runtime = "nodejs";

const reviewSchema = z
  .object({
    id: z.uuid("Valid credential id is required."),
    decision: z.enum(["approved", "needs_revision"]),
    reason: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export async function GET() {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;

    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ reviews: [] });
    }

    const supabase = createServiceRoleClient();
    if (!supabase) {
      return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    }

    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    const reviews = await listPendingSchedulingCredentialReviews(supabase, scope.tenantId, managerScope);
    return NextResponse.json({ reviews }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[admin/scheduling/credential-reviews GET]", error);
    return NextResponse.json({ error: "Failed to load credential review queue." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;

    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant before reviewing a credential." }, { status: 400 });
    }

    const raw = await req.json().catch(() => null);
    const parsed = reviewSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid credential review payload." },
        { status: 400 },
      );
    }

    const supabase = createServiceRoleClient();
    if (!supabase) {
      return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    }

    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    const result = await reviewSchedulingCredential(supabase, scope.tenantId, auth.userId, parsed.data, managerScope);
    return NextResponse.json({ review: result });
  } catch (error) {
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error("[admin/scheduling/credential-reviews POST]", error);
    return NextResponse.json({ error: "Failed to review credential." }, { status: 500 });
  }
}
