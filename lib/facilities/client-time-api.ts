import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveEffectiveAdminTenantId } from "@/lib/email-templates/resolve-effective-tenant";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { loadTenantFeatures } from "@/lib/tenant/edition-features";
import { clientTimeQuery, clientTimeReview, type ClientTimeView } from "./client-time-contract";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
export async function clientTimeRequest(request: Request, action: ClientTimeView | "approve" | "reject", id?: string) {
  try {
    const auth = await requireStaffApiSession(request);
    if (auth instanceof NextResponse) return auth;
    if (!["client_portal", "client_admin", "facility_manager"].includes(auth.role) || auth.devBypass || !auth.authUser)
      return json({ error: "Client Time access denied" }, 403);
    let payload: Record<string, unknown>;
    if (action === "approve" || action === "reject") {
      if(auth.role === "client_portal") return json({error:"Client accounts are view-only"},403);
      if (request.method !== "POST" || !z.uuid().safeParse(id).success) return json({ error: "Invalid timesheet" }, 422);
      const parsed = clientTimeReview.safeParse(await request.json().catch(() => null));
      if (!parsed.success || (action === "reject" && !parsed.data.notes)) return json({ error: action === "reject" ? "A correction reason and current timesheet version are required" : "A current timesheet version is required" }, 422);
      payload = { ...parsed.data, id };
    } else {
      if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
      const parsed = clientTimeQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
      if (!parsed.success) return json({ error: parsed.error.issues[0]?.message || "Invalid Time filters" }, 422);
      const statuses = action === "clock-ins" ? ["on_shift", "on_break", "completed", "not_clocked_in"] : ["draft", "submitted", "approved", "rejected"];
      if (parsed.data.status && !statuses.includes(parsed.data.status)) return json({ error: "Invalid Time status" }, 422);
      payload = parsed.data;
    }
    const sb = createServiceRoleClient();
    if (!sb) return json({ error: "Time service unavailable" }, 503);
    const tenantId = await resolveEffectiveAdminTenantId(sb, auth);
    if (!tenantId) return json({ error: "No authorized tenant" }, 403);
    const features = await loadTenantFeatures(sb, tenantId);
    if (features.edition !== "staffing" || !features.features.timesheets) return json({ error: "Client Time is unavailable" }, 403);
    const { data, error } = await sb.rpc("client_time_portal", { p_actor: auth.userId, p_tenant: tenantId, p_action: action, p_payload: payload });
    if (error) {
      if (error.code === "42501") return json({ error: "Access denied. Check your facility and approval permissions." }, 403);
      if (["40001", "P0001"].includes(error.code)) return json({ error: "This timesheet changed or is locked. Refresh before reviewing." }, 409);
      if (["22023", "22007", "22008", "22P02"].includes(error.code)) return json({ error: "Invalid Time filters or review details" }, 422);
      console.error("[client-time]", error);
      return json({ error: "Could not load or update Time records" }, 500);
    }
    return json(data);
  } catch (error) {
    console.error("[client-time]", error);
    return json({ error: "Time service unavailable. Try again." }, 503);
  }
}
