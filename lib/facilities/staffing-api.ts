import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveEffectiveAdminTenantId } from "@/lib/email-templates/resolve-effective-tenant";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { requireStaffingEdition } from "@/lib/tenant/smb-gating";
import { staffRequestInput, staffRequestUpdate, staffRequestVersion, staffRequestProcess, staffRequestCandidate } from "./staff-request-contract";

type Action = "list" | "read" | "create" | "update" | "cancel" | "people" | "process" | "submit_candidate" | "remove_candidate";
const headers = { "Cache-Control": "private, no-store" };
/** Routes select the action. Actor/tenant never come from query parameters or JSON. */
export async function clientStaffingRequest(request: Request, action: Action, requestId?: string) {
  const auth = await requireStaffApiSession(request);
  if (auth instanceof NextResponse) return auth;
  const internal = ["process", "submit_candidate", "remove_candidate"].includes(action);
  if(auth.role === "client_portal" && !["list","read","people"].includes(action)) return NextResponse.json({error:"Client accounts are view-only"},{status:403,headers});
  if (internal ? ["client_portal", "client_admin", "facility_manager", "candidate", "worker"].includes(auth.role) : !["client_portal", "client_admin"].includes(auth.role)) {
    return NextResponse.json({ error: "Client access denied" }, { status: 403, headers });
  }
  if (requestId !== undefined && !z.uuid().safeParse(requestId).success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400, headers });
  }
  const url = new URL(request.url);
  const view = url.searchParams.get("view") ?? "candidates";
  if (action === "people" && !["candidates", "existing-staff"].includes(view)) {
    return NextResponse.json({ error: "Invalid people view" }, { status: 400, headers });
  }
  const schemas = { create: staffRequestInput, update: staffRequestUpdate, cancel: staffRequestVersion, process: staffRequestProcess, submit_candidate: staffRequestCandidate, remove_candidate: z.object({ candidateId: z.uuid() }).strict() };
  let payload: Record<string, unknown> = {};
  if (action in schemas) {
    const schema = schemas[action as keyof typeof schemas];
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid request details" }, { status: 400, headers });
    payload = parsed.data;
  }
  const sb = createServiceRoleClient();
  if (!sb) return NextResponse.json({ error: "Service unavailable" }, { status: 503, headers });
  try {
    const tenantId = await resolveEffectiveAdminTenantId(sb, auth);
    if (!tenantId) return NextResponse.json({ error: "No authorized tenant" }, { status: 403, headers });
    const editionDenied = await requireStaffingEdition(sb, tenantId);
    if (editionDenied) return editionDenied;
    const result = await sb.rpc("client_staffing_portal", {
      p_actor: auth.userId, p_tenant: tenantId, p_action: action,
      p_payload: { ...payload, ...(requestId ? { requestId } : {}), ...(action === "people" ? { view } : {}) },
    });
    if (result.error) {
      const code = result.error.code;
      const status = code === "42501" ? 403 : code === "P0002" ? 404 : code === "40001" ? 409 : ["22023", "22007", "22008", "22P02", "23503", "23514"].includes(code) ? 400 : 500;
      if (status === 500) console.error("[client-staffing]", result.error);
      return NextResponse.json({ error: status === 403 ? "Client access denied" : status === 404 ? "Request not found" : status === 409 ? "This request changed. Reload before saving." : status === 400 ? "Invalid request details or status" : "Could not process request" }, { status, headers });
    }
    return NextResponse.json(result.data, { status: action === "create" ? 201 : 200, headers });
  } catch (error) {
    console.error("[client-staffing]", error);
    return NextResponse.json({ error: "Could not process request" }, { status: 500, headers });
  }
}
