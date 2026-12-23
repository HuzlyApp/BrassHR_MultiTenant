import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import {
  deleteWorkerQualification,
  loadTenantSchedulingEligibilityData,
  upsertWorkerQualification,
} from "@/lib/scheduling/eligibility-service";
import { parseRequiredUuid } from "@/lib/validation/uuid";

export const runtime = "nodejs";

export async function GET() {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") return NextResponse.json({ qualifications: [] });

    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

    const data = await loadTenantSchedulingEligibilityData(supabase, scope.tenantId);
    return NextResponse.json({ qualifications: data.qualifications });
  } catch (error) {
    console.error("[admin/scheduling/qualifications GET]", error);
    return NextResponse.json({ error: "Failed to load qualifications." }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant first." }, { status: 400 });
    }

    const body = (await req.json().catch(() => ({}))) as {
      workerId?: string;
      clientId?: string | null;
      facilityId?: string | null;
      status?: "cleared" | "pending" | "revoked";
      notes?: string | null;
    };
    const parsedWorker = parseRequiredUuid(body.workerId ?? "", "worker id");
    if (!parsedWorker.ok) {
      return NextResponse.json({ error: parsedWorker.error }, { status: 400 });
    }

    const status =
      body.status === "pending" || body.status === "revoked" ? body.status : "cleared";

    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

    const qualification = await upsertWorkerQualification(supabase, scope.tenantId, auth.userId, {
      workerId: parsedWorker.value,
      clientId: body.clientId ?? null,
      facilityId: body.facilityId ?? null,
      status,
      notes: body.notes ?? null,
    });
    return NextResponse.json({ qualification });
  } catch (error) {
    console.error("[admin/scheduling/qualifications PUT]", error);
    const message = error instanceof Error ? error.message : "Failed to save qualification.";
    const status = /required|not migrated|organization/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: status === 400 ? message : "Failed to save qualification." }, { status });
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
    const parsed = parseRequiredUuid(idParam ?? body?.id ?? "", "qualification id");
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

    const deleted = await deleteWorkerQualification(supabase, scope.tenantId, parsed.value);
    return NextResponse.json({ deleted });
  } catch (error) {
    console.error("[admin/scheduling/qualifications DELETE]", error);
    return NextResponse.json({ error: "Failed to remove qualification." }, { status: 500 });
  }
}
