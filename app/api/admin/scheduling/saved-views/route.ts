import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import {
  deleteSavedScheduleView,
  listSavedScheduleViews,
  normalizeScheduleFilterState,
  upsertSavedScheduleView,
} from "@/lib/scheduling/saved-views-service";
import { parseRequiredUuid } from "@/lib/validation/uuid";

export const runtime = "nodejs";

export async function GET() {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") return NextResponse.json({ views: [], persisted: false });

    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

    const result = await listSavedScheduleViews(supabase, scope.tenantId, auth.userId);
    return NextResponse.json(result);
  } catch (error) {
    console.error("[admin/scheduling/saved-views GET]", error);
    return NextResponse.json({ error: "Failed to load saved views." }, { status: 500 });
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
      name?: string;
      filters?: unknown;
      gaps?: boolean;
      range?: "day" | "week";
    };

    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

    const result = await upsertSavedScheduleView(supabase, scope.tenantId, auth.userId, {
      name: body.name ?? "",
      filters: normalizeScheduleFilterState(body.filters),
      gaps: Boolean(body.gaps),
      range: body.range === "day" ? "day" : "week",
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    console.error("[admin/scheduling/saved-views POST]", error);
    const message = error instanceof Error ? error.message : "Failed to save view.";
    const status = /required/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: status === 400 ? message : "Failed to save view." }, { status });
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

    const idParam = req.nextUrl.searchParams.get("id");
    const body = idParam ? null : ((await req.json().catch(() => ({}))) as { id?: string });
    const parsed = parseRequiredUuid(idParam ?? body?.id ?? "", "view id");
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

    const result = await deleteSavedScheduleView(supabase, scope.tenantId, auth.userId, parsed.value);
    return NextResponse.json(result);
  } catch (error) {
    console.error("[admin/scheduling/saved-views DELETE]", error);
    return NextResponse.json({ error: "Failed to delete saved view." }, { status: 500 });
  }
}
