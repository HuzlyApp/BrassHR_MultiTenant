import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import {
  applyScheduleTemplate,
  deleteScheduleTemplate,
  listScheduleTemplates,
  saveScheduleTemplate,
} from "@/lib/scheduling/schedule-admin-service";
import { resolveScheduleManagerScope } from "@/lib/scheduling/schedule-manager-scope";
import { SchedulingError } from "@/lib/scheduling/v1-contract";
import { parseRequiredUuid } from "@/lib/validation/uuid";

export const runtime = "nodejs";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET() {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") return NextResponse.json({ templates: [] });
    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    const templates = await listScheduleTemplates(supabase, scope.tenantId, managerScope);
    return NextResponse.json({ templates });
  } catch (error) {
    console.error("[admin/scheduling/templates GET]", error);
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to load templates." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant before saving a template." }, { status: 400 });
    }
    const body = (await req.json().catch(() => ({}))) as {
      action?: string;
      name?: string;
      description?: string;
      start?: string;
      end?: string;
      keepWorkers?: boolean;
      facilityIds?: string[];
      departmentId?: string | null;
      templateId?: string;
    };
    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);

    if (body.action === "apply") {
      const templateId = parseRequiredUuid(body.templateId ?? "", "templateId");
      if (!templateId.ok) return NextResponse.json({ error: templateId.error }, { status: 400 });
      const start = body.start?.trim() ?? "";
      if (!DATE_RE.test(start)) return NextResponse.json({ error: "A valid start date is required." }, { status: 400 });
      const result = await applyScheduleTemplate(
        supabase,
        scope.tenantId,
        {
          templateId: templateId.value,
          start,
          keepWorkers: body.keepWorkers,
        },
        managerScope,
      );
      return NextResponse.json(result);
    }

    const start = body.start?.trim() ?? "";
    const end = body.end?.trim() ?? "";
    if (!DATE_RE.test(start) || !DATE_RE.test(end) || start > end) {
      return NextResponse.json({ error: "Valid start and end dates are required." }, { status: 400 });
    }
    const saved = await saveScheduleTemplate(
      supabase,
      scope.tenantId,
      auth.userId,
      {
        name: body.name ?? "",
        description: body.description,
        start,
        end,
        keepWorkers: body.keepWorkers,
        facilityIds: body.facilityIds,
        departmentId: body.departmentId,
      },
      managerScope,
    );
    return NextResponse.json(saved, { status: 201 });
  } catch (error) {
    console.error("[admin/scheduling/templates POST]", error);
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Failed to save template.";
    const status = /required|no shifts|not found|valid/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: status === 400 ? message : "Failed to save template." }, { status });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant before deleting a template." }, { status: 400 });
    }
    const body = (await req.json().catch(() => ({}))) as { id?: string };
    const id = parseRequiredUuid(body.id ?? "", "template id");
    if (!id.ok) return NextResponse.json({ error: id.error }, { status: 400 });
    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    const deleted = await deleteScheduleTemplate(supabase, scope.tenantId, id.value, managerScope);
    if (!deleted) return NextResponse.json({ error: "Template not found." }, { status: 404 });
    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error("[admin/scheduling/templates DELETE]", error);
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to delete template." }, { status: 500 });
  }
}
