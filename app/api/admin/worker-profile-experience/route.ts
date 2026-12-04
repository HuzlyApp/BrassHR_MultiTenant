import { NextRequest, NextResponse } from "next/server";
import { writeActivityLog } from "@/lib/audit/activity-log";
import { formatApiError } from "@/lib/api/format-api-error";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { canAccessWorkerRecord } from "@/lib/auth/worker-record-access";
import {
  loadWorkerProfileExperience,
  normalizeWorkerProfileExperienceItems,
  saveWorkerProfileExperience,
} from "@/lib/admin/worker-profile-experience";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { parseRequiredUuid } from "@/lib/validation/uuid";

export const runtime = "nodejs";

async function resolveWorkerAccess(workerIdRaw: string, applicationIdRaw?: string | null) {
  const idCheck = parseRequiredUuid(workerIdRaw, "workerId");
  if (!idCheck.ok) {
    return { error: NextResponse.json({ error: idCheck.error }, { status: 400 }) };
  }

  const applicationIdCheck = applicationIdRaw?.trim()
    ? parseRequiredUuid(applicationIdRaw.trim(), "applicationId")
    : null;
  if (applicationIdCheck && !applicationIdCheck.ok) {
    return { error: NextResponse.json({ error: applicationIdCheck.error }, { status: 400 }) };
  }

  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return { error: auth };

  const supabase = createServiceRoleClient();
  if (!supabase) {
    return {
      error: NextResponse.json({ error: "Supabase service role not configured" }, { status: 503 }),
    };
  }

  const { data: worker, error } = await supabase
    .from("worker")
    .select("id, user_id, tenant_id")
    .eq("id", idCheck.value)
    .maybeSingle();

  if (error) throw error;
  if (!worker?.id || !worker.tenant_id) {
    return { error: NextResponse.json({ error: "Worker not found" }, { status: 404 }) };
  }

  if (!(await canAccessWorkerRecord(auth, { id: String(worker.id), user_id: worker.user_id }))) {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }

  const tenantId = String(worker.tenant_id);
  const scope = await resolveStaffTenantScope(auth.authUser);
  if (scope.mode === "scoped" && scope.tenantId !== tenantId) {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }

  return {
    supabase,
    workerId: String(worker.id),
    tenantId,
    userId: auth.devBypass ? null : auth.userId,
    applicationId: applicationIdCheck?.ok ? applicationIdCheck.value : null,
  };
}

export async function GET(req: NextRequest) {
  try {
    const workerIdRaw = req.nextUrl.searchParams.get("workerId")?.trim() || "";
    const applicationIdRaw = req.nextUrl.searchParams.get("applicationId")?.trim() || "";
    if (!workerIdRaw) {
      return NextResponse.json({ error: "Missing workerId" }, { status: 400 });
    }

    const resolved = await resolveWorkerAccess(workerIdRaw, applicationIdRaw);
    if ("error" in resolved && resolved.error) return resolved.error;

    const experience = await loadWorkerProfileExperience(resolved.supabase, resolved.workerId, {
      jobApplicationId: resolved.applicationId,
    });
    return NextResponse.json({ experience: experience.items, resumeId: experience.resumeId });
  } catch (err) {
    console.error("[admin/worker-profile-experience GET]", err);
    return NextResponse.json({ error: formatApiError(err) }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      workerId?: string;
      applicationId?: string;
      items?: unknown;
    };
    const workerIdRaw = body.workerId?.trim() || "";
    if (!workerIdRaw) {
      return NextResponse.json({ error: "Missing workerId" }, { status: 400 });
    }

    const items = normalizeWorkerProfileExperienceItems(body.items);
    for (const [index, item] of items.entries()) {
      if (!item.company.trim() || !item.position.trim()) {
        return NextResponse.json(
          {
            error: `Experience entry ${index + 1} needs both company and position.`,
          },
          { status: 400 }
        );
      }
    }

    const resolved = await resolveWorkerAccess(workerIdRaw, body.applicationId);
    if ("error" in resolved && resolved.error) return resolved.error;

    const { supabase, workerId, tenantId, userId, applicationId } = resolved;

    let saved;
    try {
      saved = await saveWorkerProfileExperience(supabase, workerId, items, {
        jobApplicationId: applicationId,
      });
    } catch (saveErr) {
      const message =
        saveErr instanceof Error ? saveErr.message : "Could not save experience";
      if (message.toLowerCase().includes("upload a resume")) {
        return NextResponse.json({ error: message }, { status: 409 });
      }
      throw saveErr;
    }

    void writeActivityLog({
      actorUserId: userId,
      tenantId,
      action: "worker.profile_experience.update",
      entityType: "worker",
      entityId: workerId,
      metadata: {
        route: "PUT /api/admin/worker-profile-experience",
        resume_id: saved.resumeId,
        item_count: saved.items.length,
      },
      request: req,
    });

    return NextResponse.json({
      ok: true,
      resumeId: saved.resumeId,
      experience: saved.items,
    });
  } catch (err) {
    console.error("[admin/worker-profile-experience PUT]", err);
    return NextResponse.json({ error: formatApiError(err) }, { status: 500 });
  }
}
