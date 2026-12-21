import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { listUnpublishedChanges, publishScheduleChanges } from "@/lib/scheduling/schedule-admin-service";

export const runtime = "nodejs";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") return NextResponse.json({ changes: [] });
    const start = req.nextUrl.searchParams.get("start")?.trim() ?? "";
    const end = req.nextUrl.searchParams.get("end")?.trim() ?? "";
    if (!DATE_RE.test(start) || !DATE_RE.test(end) || start > end) {
      return NextResponse.json({ error: "Valid start and end dates are required." }, { status: 400 });
    }
    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    const changes = await listUnpublishedChanges(supabase, scope.tenantId, start, end);
    return NextResponse.json({ changes });
  } catch (error) {
    console.error("[admin/scheduling/publish GET]", error);
    return NextResponse.json({ error: "Failed to load unpublished changes." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant before publishing." }, { status: 400 });
    }
    const body = (await req.json().catch(() => ({}))) as { start?: string; end?: string; facilityId?: string | null };
    const start = body.start?.trim() ?? "";
    const end = body.end?.trim() ?? "";
    if (!DATE_RE.test(start) || !DATE_RE.test(end) || start > end) {
      return NextResponse.json({ error: "Valid start and end dates are required." }, { status: 400 });
    }
    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    const result = await publishScheduleChanges(supabase, scope.tenantId, auth.userId, {
      start,
      end,
      facilityId: body.facilityId ?? null,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("[admin/scheduling/publish POST]", error);
    return NextResponse.json({ error: "Failed to publish the schedule." }, { status: 500 });
  }
}
