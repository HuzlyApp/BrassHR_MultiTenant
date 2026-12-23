import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import {
  deletePositionRequiredCredential,
  loadTenantSchedulingEligibilityData,
  upsertPositionRequiredCredential,
} from "@/lib/scheduling/eligibility-service";
import { parseRequiredUuid } from "@/lib/validation/uuid";

export const runtime = "nodejs";

export async function GET() {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") return NextResponse.json({ rules: [] });

    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

    const data = await loadTenantSchedulingEligibilityData(supabase, scope.tenantId);
    return NextResponse.json({ rules: data.requiredCredentials });
  } catch (error) {
    console.error("[admin/scheduling/credentials-config GET]", error);
    return NextResponse.json({ error: "Failed to load required credential rules." }, { status: 500 });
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
      facilityId?: string | null;
      positionTitle?: string;
      credentialName?: string;
      isMandatory?: boolean;
    };

    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

    const rule = await upsertPositionRequiredCredential(supabase, scope.tenantId, auth.userId, {
      facilityId: body.facilityId ?? null,
      positionTitle: body.positionTitle ?? "",
      credentialName: body.credentialName ?? "",
      isMandatory: body.isMandatory !== false,
    });
    return NextResponse.json({ rule }, { status: 201 });
  } catch (error) {
    console.error("[admin/scheduling/credentials-config POST]", error);
    const message = error instanceof Error ? error.message : "Failed to save credential rule.";
    const status = /required|not migrated/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: status === 400 ? message : "Failed to save credential rule." }, { status });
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
    const parsed = parseRequiredUuid(idParam ?? body?.id ?? "", "rule id");
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

    const deleted = await deletePositionRequiredCredential(supabase, scope.tenantId, parsed.value);
    return NextResponse.json({ deleted });
  } catch (error) {
    console.error("[admin/scheduling/credentials-config DELETE]", error);
    return NextResponse.json({ error: "Failed to delete credential rule." }, { status: 500 });
  }
}
