import "server-only";
import type { StaffApiAuthContext } from "@/lib/auth/api-session";
import { getCachedStaffTenantScope } from "@/lib/auth/cached-staff-auth";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { requireStaffingEdition } from "@/lib/tenant/smb-gating";
import { loadClientFacilityRoster } from "./client-roster";
import { currentClientScheduleRange, loadClientPortalData, type ClientPortalData } from "./client-portal-data";
import { loadClientActorScope, loadClientPortalPermissions, resolveEffectiveClientPermissions } from "./client-portal-permissions";
import { loadClientScheduleBundle } from "./client-portal-scheduling";
import type { ClientPortalView } from "./client-portal-nav";
import type { FacilityWorkspace } from "./workspace-types";

/** Seed the page after session and actor checks, without a second browser request. */
export async function loadClientPortalInitialData(auth: StaffApiAuthContext, view: ClientPortalView): Promise<{ initialData: ClientPortalData | null; initialError: string }> {
  try {
    if (auth.role !== "client_portal") throw new Error("Client session required");
    const scope = await getCachedStaffTenantScope(auth.authUser);
    const sb = createServiceRoleClient();
    if (scope.mode !== "scoped" || !sb) throw new Error("Client scope unavailable");
    const editionDenied = await requireStaffingEdition(sb, scope.tenantId);
    if (editionDenied) throw new Error("Client portal unavailable for this edition");
    const result = await sb.rpc("facility_workspace", { p_actor: auth.userId, p_tenant: scope.tenantId, p_facility: null, p_action: "view", p_payload: {} });
    if (result.error || !result.data?.isClient) throw new Error("Client facility access denied");
    const workspace = await loadClientFacilityRoster(sb, scope.tenantId, result.data as FacilityWorkspace);
    let initialData: ClientPortalData;
    if (view === "schedule" && workspace.client?.id) {
      const range = currentClientScheduleRange();
      const [actorScope, rawPermissions] = await Promise.all([
        loadClientActorScope(sb, scope.tenantId, auth.userId, workspace.client.id),
        loadClientPortalPermissions(sb, scope.tenantId, workspace.client.id),
      ]);
      const permissions = resolveEffectiveClientPermissions(rawPermissions, actorScope.portalRole);
      const bundle = await loadClientScheduleBundle({
        sb,
        tenantId: scope.tenantId,
        clientId: workspace.client.id,
        workspace,
        permissions,
        allowedDepartmentIds: actorScope.departmentIds,
        start: range.start,
        end: range.end,
      });
      initialData = {
        ...workspace,
        portalRole: actorScope.portalRole,
        allowedDepartmentIds: actorScope.departmentIds,
        clientPermissions: permissions,
        departments: bundle.departments,
        scheduleShifts: bundle.shifts,
        attendanceLogs: bundle.attendanceLogs,
        pendingApprovalsCount: bundle.pendingApprovalsCount,
        notifications: bundle.notifications,
      };
    } else {
      initialData = await loadClientPortalData(
        sb,
        scope.tenantId,
        auth.userId,
        workspace,
        view,
        view === "schedule" ? currentClientScheduleRange() : undefined,
      );
    }
    return { initialData, initialError: "" };
  } catch (error) {
    console.error("[client-portal-page]", error instanceof Error ? error.message : "Client data unavailable");
    return { initialData: null, initialError: "Could not load your client portal. Try again or contact your administrator." };
  }
}
