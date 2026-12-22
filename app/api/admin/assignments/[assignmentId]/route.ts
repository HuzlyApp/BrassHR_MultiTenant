import { NextRequest, NextResponse } from "next/server";
import { updateTenantAssignment } from "@/lib/assignments/assignment-service";
import { updateAssignmentSchema } from "@/lib/assignments/validation";
import { FacilityValidationError } from "@/lib/facilities/errors";
import { resolveStaffFacilityTenantContext } from "@/lib/facilities/staff-tenant-access";
import { parseRequiredUuid } from "@/lib/validation/uuid";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ assignmentId: string }> };

export async function PATCH(req: NextRequest, context: RouteContext) {
  try {
    const resolved = await resolveStaffFacilityTenantContext();
    if ("error" in resolved && resolved.error) return resolved.error;

    const { assignmentId: assignmentIdRaw } = await context.params;
    const idCheck = parseRequiredUuid(assignmentIdRaw, "assignmentId");
    if (!idCheck.ok) {
      return NextResponse.json({ error: idCheck.error }, { status: 400 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
    }

    const parsed = updateAssignmentSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        { error: firstIssue?.message || "Invalid assignment update." },
        { status: 422 }
      );
    }

    const updated = await updateTenantAssignment(
      resolved.supabase,
      resolved.tenantId,
      idCheck.value,
      parsed.data
    );
    return NextResponse.json({ assignment: updated });
  } catch (err) {
    if (err instanceof FacilityValidationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[admin/assignments/[assignmentId] PATCH]", err);
    const message = err instanceof Error ? err.message : "Could not update assignment.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, context: RouteContext) {
  try {
    const resolved = await resolveStaffFacilityTenantContext();
    if ("error" in resolved && resolved.error) return resolved.error;

    const { assignmentId: assignmentIdRaw } = await context.params;
    const idCheck = parseRequiredUuid(assignmentIdRaw, "assignmentId");
    if (!idCheck.ok) {
      return NextResponse.json({ error: idCheck.error }, { status: 400 });
    }

    const cancelled = await updateTenantAssignment(resolved.supabase, resolved.tenantId, idCheck.value, {
      action: "cancel",
    });
    return NextResponse.json({ assignment: cancelled });
  } catch (err) {
    if (err instanceof FacilityValidationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[admin/assignments/[assignmentId] DELETE]", err);
    const message = err instanceof Error ? err.message : "Could not cancel assignment.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
