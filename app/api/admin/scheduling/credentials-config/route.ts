import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import {
  deletePositionRequiredCredential,
  isSchedulingRelationMissing,
  loadTenantSchedulingEligibilityData,
  upsertPositionRequiredCredential,
} from "@/lib/scheduling/eligibility-service";
import {
  assertFacilityInScope,
  isFacilityAllowedByScope,
  resolveScheduleManagerScope,
} from "@/lib/scheduling/schedule-manager-scope";
import { SchedulingError } from "@/lib/scheduling/v1-contract";
import { parseRequiredUuid } from "@/lib/validation/uuid";

export const runtime = "nodejs";

export async function GET() {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") return NextResponse.json({ rules: [], facilities: [], positions: [] });

    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

    const [data, managerScope, facilitiesRes, jobsRes] = await Promise.all([
      loadTenantSchedulingEligibilityData(supabase, scope.tenantId),
      resolveScheduleManagerScope(supabase, auth, scope.tenantId),
      supabase
        .from("facility")
        .select("id, name")
        .eq("tenant_id", scope.tenantId)
        .is("archived_at", null)
        .order("name", { ascending: true }),
      supabase
        .from("job_requisitions")
        .select("job_role, title, public_title")
        .eq("tenant_id", scope.tenantId)
        .is("archived_at", null)
        .limit(100),
    ]);

    const rules = managerScope.isScoped
      ? data.requiredCredentials.filter(
          (rule) => rule.facilityId === null || isFacilityAllowedByScope(managerScope, rule.facilityId),
        )
      : data.requiredCredentials;

    const facilities = ((facilitiesRes.data ?? []) as Array<{ id: string; name?: string | null }>)
      .map((row) => ({ id: String(row.id), name: row.name?.trim() || "Location" }))
      .filter((row) => !managerScope.isScoped || isFacilityAllowedByScope(managerScope, row.id));

    const positionSet = new Set<string>();
    for (const rule of rules) {
      if (rule.positionTitle.trim()) positionSet.add(rule.positionTitle.trim());
    }
    for (const job of (jobsRes.data ?? []) as Array<{ job_role?: string | null; title?: string | null; public_title?: string | null }>) {
      const candidate = job.job_role?.trim() || job.public_title?.trim() || job.title?.trim();
      if (candidate) positionSet.add(candidate);
    }

    return NextResponse.json({
      rules,
      facilities,
      positions: Array.from(positionSet).sort((a, b) => a.localeCompare(b)),
    });
  } catch (error) {
    console.error("[admin/scheduling/credentials-config GET]", error);
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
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

    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    const trimmedFacilityId = body.facilityId?.trim() || null;
    if (managerScope.isScoped) {
      if (!trimmedFacilityId) {
        throw new SchedulingError(
          "Scoped managers must select an assigned location for credential rules.",
          "FORBIDDEN",
          403,
        );
      }
      assertFacilityInScope(managerScope, trimmedFacilityId);
    }

    const rule = await upsertPositionRequiredCredential(supabase, scope.tenantId, auth.userId, {
      facilityId: trimmedFacilityId,
      positionTitle: body.positionTitle ?? "",
      credentialName: body.credentialName ?? "",
      isMandatory: body.isMandatory !== false,
    });
    return NextResponse.json({ rule }, { status: 201 });
  } catch (error) {
    console.error("[admin/scheduling/credentials-config POST]", error);
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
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

    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    if (managerScope.isScoped) {
      const { data: existing, error: lookupError } = await supabase
        .from("position_required_credentials")
        .select("id, facility_id")
        .eq("tenant_id", scope.tenantId)
        .eq("id", parsed.value)
        .maybeSingle();
      if (lookupError && !isSchedulingRelationMissing(lookupError)) throw lookupError;
      if (!existing) {
        throw new SchedulingError("This credential rule is outside your assigned scope.", "FORBIDDEN", 403);
      }
      const facId = (existing as { facility_id?: string | null }).facility_id ?? null;
      if (!facId) {
        throw new SchedulingError(
          "Only an Admin can delete tenant-wide credential rules.",
          "FORBIDDEN",
          403,
        );
      }
      assertFacilityInScope(managerScope, facId);
    }

    const deleted = await deletePositionRequiredCredential(supabase, scope.tenantId, parsed.value);
    return NextResponse.json({ deleted });
  } catch (error) {
    console.error("[admin/scheduling/credentials-config DELETE]", error);
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to delete credential rule." }, { status: 500 });
  }
}
