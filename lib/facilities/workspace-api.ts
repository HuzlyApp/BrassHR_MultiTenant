import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveEffectiveAdminTenantId } from "@/lib/email-templates/resolve-effective-tenant";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { facilityAccessSchema } from "./access-input";
import { facilityPersonDetailResponse } from "./person-detail";
import { loadClientAdminCapabilities } from "./client-permissions.server";
import { clientResourceForView } from "./client-permissions";
import { loadClientFacilityRoster } from "./client-roster";
import { loadClientPortalData, type ClientPortalData, type ClientScheduleRange } from "./client-portal-data";
import { loadClientActorScope, loadClientPortalPermissions, resolveEffectiveClientPermissions } from "./client-portal-permissions";
import { loadClientScheduleBundle } from "./client-portal-scheduling";
import { isClientPortalView } from "./client-portal-nav";
import type { FacilityWorkspace, RosterPerson } from "./workspace-types";

const assignmentSchema = z.object({ kind: z.enum(["applicant", "worker"]), personId: z.string().uuid() });
const removalSchema = z.object({ assignmentId: z.string().uuid() });

export async function facilityWorkspaceRequest(request: Request, input: { facilityId?: string; userId?: string; accessOptions?: boolean; linkClient?: boolean; person?: { kind: string; personId: string } }) {
  const auth = await requireStaffApiSession(request);
  if (auth instanceof NextResponse) return auth;
  const sb = createServiceRoleClient();
  if (!sb) return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  try {
    const tenantId = await resolveEffectiveAdminTenantId(sb, auth);
    if (!tenantId) return NextResponse.json({ error: "No authorized tenant" }, { status: 403 });
    const url = new URL(request.url);
    const view = url.searchParams.get("view");
    const personView = url.searchParams.get("personView");
    if (input.person && personView && !["profile", "resume", "documents"].includes(personView)) {
      return NextResponse.json({ error: "Invalid person view" }, { status: 400 });
    }
    if (view && (!isClientPortalView(view) || !["client_portal", "client_admin"].includes(auth.role) || request.method !== "GET" || input.person)) {
      return NextResponse.json({ error: "Invalid portal view" }, { status: 400 });
    }
    if (input.person && (request.method !== "GET" || !z.enum(["applicant", "worker"]).safeParse(input.person.kind).success || !z.string().uuid().safeParse(input.person.personId).success)) {
      return NextResponse.json({ error: "Invalid person" }, { status: 400 });
    }
    if (auth.role === "client_admin") {
      const resource = input.person ? "client_worker_details" : view ? clientResourceForView(view) : "client_dashboard";
      const allowed = resource ? await sb.rpc("client_admin_feature_allowed", { p_actor: auth.userId, p_tenant: tenantId, p_resource: resource, p_action: "view" }) : null;
      if (allowed?.error || allowed?.data !== true) return NextResponse.json({error:"Client feature disabled"},{status:403});
      if (input.person && url.searchParams.get("file")) {
        const download = await sb.rpc("client_admin_feature_allowed", {p_actor:auth.userId,p_tenant:tenantId,p_resource:"client_download",p_action:"view"});
        if (download.error || download.data !== true) return NextResponse.json({error:"Client downloads disabled"},{status:403});
      }
    }
    const facilityId = input.facilityId ?? url.searchParams.get("facilityId") ?? undefined;
    if ((facilityId && !z.string().uuid().safeParse(facilityId).success) ||
      (input.userId && !z.string().uuid().safeParse(input.userId).success)) {
      return NextResponse.json({ error: "Invalid identifier" }, { status: 400 });
    }
    let action = input.accessOptions ? "access_options" : input.userId ? "access" : "view";
    let payload: Record<string, unknown> = input.userId ? { userId: input.userId } : {};
    if (!input.person && request.method === "GET" && url.searchParams.get("options") === "1") {
      action = "options";
    }
    if (request.method !== "GET") {
      const body = await request.json().catch(() => null);
      const parsed = (input.linkClient ? z.object({ clientId: z.string().uuid(), previousClientId: z.string().uuid().nullable() }) : input.userId ? facilityAccessSchema : request.method === "DELETE" ? removalSchema : assignmentSchema).safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Invalid assignment details" }, { status: 400 });
      payload = { ...parsed.data, ...(input.userId ? { userId: input.userId } : {}) };
      action = input.linkClient ? "link_client" : input.userId ? "set_access" : request.method === "DELETE" ? "unassign" : "assign";
    }
    // Client profiles follow the same live request/job/roster relationships as People.
    // The RPC rechecks membership and facility grants before returning any person.
    const { data: rpcData, error } = input.person && ["client_portal", "client_admin"].includes(auth.role)
      ? await sb.rpc("client_staffing_portal", {
        p_actor: auth.userId, p_tenant: tenantId, p_action: "people", p_payload: { view: "all" },
      })
      : await sb.rpc(input.userId ? "facility_workspace_time_access" : "facility_workspace", {
        p_actor: auth.userId, p_tenant: tenantId, p_facility: facilityId ?? null, p_action: action, p_payload: payload,
      });
    if (error) {
      const status = error.code === "42501" ? 403 : ["22023", "22P02", "23503", "23505"].includes(error.code) ? 400 : 500;
      if (status === 500) console.error("[facility-workspace]", error);
      return NextResponse.json({ error: status === 403 ? "Facility access denied" : status === 400 ? "Invalid assignment" : "Could not load facility data" }, { status });
    }
    const capabilities = auth.role === "client_admin" ? await loadClientAdminCapabilities(sb, tenantId) : undefined;
    const data = rpcData?.isClient && ["client_portal", "client_admin"].includes(auth.role) && view !== "staff-requests" && view !== "people" ? await loadClientFacilityRoster(sb, tenantId, rpcData as FacilityWorkspace, facilityId) : rpcData;
    if (capabilities && data?.isClient) {
      if (!capabilities.has("client_people")) data.people = [];
      if (!capabilities.has("client_users")) data.managers = [];
      data.clientCapabilities = [...capabilities];
    }
    if (input.person) {
      const person = (data?.people as RosterPerson[] | undefined)?.find(p => p.kind === input.person!.kind && p.person_id === input.person!.personId && (!facilityId || p.facility_id === facilityId));
      if (!person) return NextResponse.json({ error: "Facility access denied" }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
      if (personView === "profile" || personView === "resume" || personView === "documents") {
        return await facilityPersonDetailResponse(sb, tenantId, person, url.searchParams.get("file"), personView);
      }
      return await facilityPersonDetailResponse(sb, tenantId, person, url.searchParams.get("file"));
    }
    if (view && isClientPortalView(view)) {
      if (!data?.isClient) return NextResponse.json({ error: "Client access denied" }, { status: 403 });
      let range: ClientScheduleRange | undefined;
      if (view === "schedule") {
        const start = url.searchParams.get("start")?.trim() ?? "";
        const end = url.searchParams.get("end")?.trim() ?? "";
        if (start || end) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) {
            return NextResponse.json({ error: "Invalid schedule range" }, { status: 400 });
          }
          range = { start, end };
        }
      }
      if (view === "schedule" && data.client?.id) {
        const scheduleRange = range ?? {
          start: new Date().toISOString().slice(0, 10),
          end: new Date().toISOString().slice(0, 10),
        };
        const [scope, rawPermissions] = await Promise.all([
          loadClientActorScope(sb, tenantId, auth.userId, data.client.id),
          loadClientPortalPermissions(sb, tenantId, data.client.id),
        ]);
        const permissions = resolveEffectiveClientPermissions(rawPermissions, scope.portalRole);
        const bundle = await loadClientScheduleBundle({
          sb,
          tenantId,
          clientId: data.client.id,
          workspace: data as FacilityWorkspace,
          permissions,
          allowedDepartmentIds: scope.departmentIds,
          start: scheduleRange.start,
          end: scheduleRange.end,
        });
        const portalData: ClientPortalData = {
          ...(data as FacilityWorkspace),
          portalRole: scope.portalRole,
          allowedDepartmentIds: scope.departmentIds,
          clientPermissions: permissions,
          departments: bundle.departments,
          scheduleShifts: bundle.shifts,
          attendanceLogs: bundle.attendanceLogs,
          pendingApprovalsCount: bundle.pendingApprovalsCount,
          notifications: bundle.notifications,
        };
        return NextResponse.json(portalData, { headers: { "Cache-Control": "private, no-store" } });
      }
      const portalData = await loadClientPortalData(sb, tenantId, auth.userId, data as FacilityWorkspace, view, range, capabilities);
      return NextResponse.json(portalData, { headers: { "Cache-Control": "private, no-store" } });
    }
    return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[facility-workspace]", error);
    return NextResponse.json({ error: "Could not process facility request" }, { status: 500 });
  }
}
