import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveEffectiveAdminTenantId } from "@/lib/email-templates/resolve-effective-tenant";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { facilityAccessSchema } from "./access-input";

const assignmentSchema = z.object({ kind: z.enum(["applicant", "worker"]), personId: z.string().uuid() });
const removalSchema = z.object({ assignmentId: z.string().uuid() });

export async function facilityWorkspaceRequest(request: Request, input: { facilityId?: string; userId?: string; accessOptions?: boolean; linkClient?: boolean }) {
  const auth = await requireStaffApiSession(request);
  if (auth instanceof NextResponse) return auth;
  const sb = createServiceRoleClient();
  if (!sb) return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  try {
    const tenantId = await resolveEffectiveAdminTenantId(sb, auth);
    if (!tenantId) return NextResponse.json({ error: "No authorized tenant" }, { status: 403 });
    const url = new URL(request.url);
    const facilityId = input.facilityId ?? url.searchParams.get("facilityId") ?? undefined;
    if ((facilityId && !z.string().uuid().safeParse(facilityId).success) ||
      (input.userId && !z.string().uuid().safeParse(input.userId).success)) {
      return NextResponse.json({ error: "Invalid identifier" }, { status: 400 });
    }
    let action = input.accessOptions ? "access_options" : input.userId ? "access" : "view";
    let payload: Record<string, unknown> = input.userId ? { userId: input.userId } : {};
    if (request.method === "GET" && url.searchParams.get("options") === "1") {
      action = "options";
    }
    if (request.method !== "GET") {
      const body = await request.json().catch(() => null);
      const parsed = (input.linkClient ? z.object({ clientId: z.string().uuid(), previousClientId: z.string().uuid().nullable() }) : input.userId ? facilityAccessSchema : request.method === "DELETE" ? removalSchema : assignmentSchema).safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Invalid assignment details" }, { status: 400 });
      payload = { ...parsed.data, ...(input.userId ? { userId: input.userId } : {}) };
      action = input.linkClient ? "link_client" : input.userId ? "set_access" : request.method === "DELETE" ? "unassign" : "assign";
    }
    const { data, error } = await sb.rpc("facility_workspace", {
      p_actor: auth.userId, p_tenant: tenantId, p_facility: facilityId ?? null, p_action: action, p_payload: payload,
    });
    if (error) {
      const status = error.code === "42501" ? 403 : ["22023", "22P02", "23503", "23505"].includes(error.code) ? 400 : 500;
      if (status === 500) console.error("[facility-workspace]", error);
      return NextResponse.json({ error: status === 403 ? "Facility access denied" : status === 400 ? "Invalid assignment" : "Could not load facility data" }, { status });
    }
    return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[facility-workspace]", error);
    return NextResponse.json({ error: "Could not process facility request" }, { status: 500 });
  }
}
