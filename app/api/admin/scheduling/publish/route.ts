import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { loadPublishReview, publishScheduleChanges } from "@/lib/scheduling/schedule-publish";
import { assertFacilityInScope, resolveScheduleManagerScope } from "@/lib/scheduling/schedule-manager-scope";
import { SchedulingError } from "@/lib/scheduling/v1-contract";
import type { PublishScope } from "@/lib/scheduling/schedule-publish-shared";

export const runtime = "nodejs";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SCOPES = new Set<PublishScope>(["all", "location", "department", "day"]);

export async function GET(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ changes: [], locations: [], departments: [], days: [] });
    }
    const start = req.nextUrl.searchParams.get("start")?.trim() ?? "";
    const end = req.nextUrl.searchParams.get("end")?.trim() ?? "";
    if (!DATE_RE.test(start) || !DATE_RE.test(end) || start > end) {
      return NextResponse.json({ error: "Valid start and end dates are required." }, { status: 400 });
    }
    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    const review = await loadPublishReview(
      supabase,
      scope.tenantId,
      start,
      end,
      managerScope.isScoped ? managerScope.facilityIds : null,
    );
    return NextResponse.json(review);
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
    const body = (await req.json().catch(() => ({}))) as {
      start?: string;
      end?: string;
      facilityId?: string | null;
      scope?: string;
      scopeValue?: string | null;
      changeIds?: string[];
      notifyPush?: boolean;
      notifySms?: boolean;
      notifyEmail?: boolean;
    };
    const start = body.start?.trim() ?? "";
    const end = body.end?.trim() ?? "";
    if (!DATE_RE.test(start) || !DATE_RE.test(end) || start > end) {
      return NextResponse.json({ error: "Valid start and end dates are required." }, { status: 400 });
    }
    const publishScope = SCOPES.has(body.scope as PublishScope) ? (body.scope as PublishScope) : undefined;
    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    if (body.facilityId) {
      assertFacilityInScope(managerScope, body.facilityId);
    }
    if (publishScope === "location" && body.scopeValue) {
      assertFacilityInScope(managerScope, body.scopeValue);
    }
    const result = await publishScheduleChanges(supabase, scope.tenantId, auth.userId, {
      start,
      end,
      facilityId: body.facilityId ?? null,
      scope: publishScope,
      scopeValue: body.scopeValue ?? null,
      changeIds: Array.isArray(body.changeIds) ? body.changeIds.filter((id) => typeof id === "string" && id.trim()) : null,
      notifyPush: body.notifyPush,
      notifySms: body.notifySms,
      notifyEmail: body.notifyEmail,
      allowedFacilityIds: managerScope.isScoped ? managerScope.facilityIds : null,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("[admin/scheduling/publish POST]", error);
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Failed to publish the schedule.";
    const status = /select at least one|valid/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: status === 400 ? message : "Failed to publish the schedule." }, { status });
  }
}
