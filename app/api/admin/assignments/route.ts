import { NextRequest, NextResponse } from "next/server";
import { createTenantAssignments, listTenantAssignments } from "@/lib/assignments/assignment-service";
import { createAssignmentSchema } from "@/lib/assignments/validation";
import { FacilityValidationError } from "@/lib/facilities/errors";
import { resolveStaffFacilityTenantContext } from "@/lib/facilities/staff-tenant-access";
import { ServiceAreaDeniedError } from "@/lib/service-area/errors";
import { serviceAreaDeniedResponse } from "@/lib/service-area/http";

export const runtime = "nodejs";

export async function GET() {
  try {
    const resolved = await resolveStaffFacilityTenantContext();
    if ("error" in resolved && resolved.error) return resolved.error;

    const payload = await listTenantAssignments(resolved.supabase, resolved.tenantId);
    return NextResponse.json(payload);
  } catch (err) {
    console.error("[admin/assignments GET]", err);
    const message = err instanceof Error ? err.message : "Unable to load assignments.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const resolved = await resolveStaffFacilityTenantContext();
    if ("error" in resolved && resolved.error) return resolved.error;

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
    }

    const parsed = createAssignmentSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        { error: firstIssue?.message || "Invalid assignment details." },
        { status: 422 }
      );
    }

    const result = await createTenantAssignments(resolved.supabase, resolved.tenantId, parsed.data);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof FacilityValidationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof ServiceAreaDeniedError) {
      return serviceAreaDeniedResponse(err);
    }
    console.error("[admin/assignments POST]", err);
    const message = err instanceof Error ? err.message : "Could not create assignment.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
