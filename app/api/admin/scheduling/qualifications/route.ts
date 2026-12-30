import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import {
  deleteWorkerQualification,
  isSchedulingRelationMissing,
  loadTenantSchedulingEligibilityData,
  upsertWorkerQualification,
} from "@/lib/scheduling/eligibility-service";
import {
  assertClientInScope,
  assertFacilityInScope,
  isClientAllowedByScope,
  isFacilityAllowedByScope,
  resolveScheduleManagerScope,
  assertWorkerInScheduleScope,
} from "@/lib/scheduling/schedule-manager-scope";
import { SchedulingError } from "@/lib/scheduling/v1-contract";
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

    const [data, managerScope] = await Promise.all([
      loadTenantSchedulingEligibilityData(supabase, scope.tenantId),
      resolveScheduleManagerScope(supabase, auth, scope.tenantId),
    ]);
    const qualifications = managerScope.isScoped
      ? data.qualifications.filter((row) => {
          if (row.facilityId) return isFacilityAllowedByScope(managerScope, row.facilityId);
          if (row.clientId) return isClientAllowedByScope(managerScope, row.clientId);
          return false;
        })
      : data.qualifications;
    return NextResponse.json({ qualifications });
  } catch (error) {
    console.error("[admin/scheduling/qualifications GET]", error);
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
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

    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    if (managerScope.isScoped) {
      if (body.facilityId?.trim()) {
        assertFacilityInScope(managerScope, body.facilityId.trim());
      } else if (body.clientId?.trim()) {
        assertClientInScope(managerScope, body.clientId.trim());
      } else {
        assertFacilityInScope(managerScope, null);
      }
      await assertWorkerInScheduleScope(supabase, scope.tenantId, managerScope, parsedWorker.value, {
        requirePositiveMatch: true,
      });
    }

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
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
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

    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    if (managerScope.isScoped) {
      const { data: existing, error: lookupError } = await supabase
        .from("worker_qualifications")
        .select("id, facility_id, client_id")
        .eq("tenant_id", scope.tenantId)
        .eq("id", parsed.value)
        .maybeSingle();
      if (lookupError && !isSchedulingRelationMissing(lookupError)) throw lookupError;
      if (!existing) {
        throw new SchedulingError("This qualification is outside your assigned scope.", "FORBIDDEN", 403);
      }
      const row = existing as { facility_id?: string | null; client_id?: string | null };
      if (row.facility_id) {
        assertFacilityInScope(managerScope, row.facility_id);
      } else {
        assertClientInScope(managerScope, row.client_id);
      }
    }

    const deleted = await deleteWorkerQualification(supabase, scope.tenantId, parsed.value);
    return NextResponse.json({ deleted });
  } catch (error) {
    console.error("[admin/scheduling/qualifications DELETE]", error);
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to remove qualification." }, { status: 500 });
  }
}
