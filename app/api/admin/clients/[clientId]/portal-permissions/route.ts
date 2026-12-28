import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { loadSessionGrants } from "@/lib/auth/module-access.server";
import { resolveEffectiveAdminTenantId } from "@/lib/email-templates/resolve-effective-tenant";
import {
  ClientPortalScopeError,
  clientPortalPermissionsInputSchema,
  clientPortalUserScopeInputSchema,
  detectClientPermissionPreset,
  loadClientPermissionAudit,
  loadClientPortalPermissions,
  loadClientPortalUsers,
  updateClientPortalUserScope,
  upsertClientPortalPermissions,
} from "@/lib/facilities/client-portal-permissions";
import { loadClientDepartmentsForFacilities } from "@/lib/facilities/client-portal-scheduling";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { requireStaffingEdition } from "@/lib/tenant/smb-gating";
import { parseRequiredUuid } from "@/lib/validation/uuid";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type SessionGrants = Extract<Awaited<ReturnType<typeof loadSessionGrants>>, { ok: true }>["grants"];

function canManageClientPortal(grants: SessionGrants, role: string, godAdmin: boolean): boolean {
  if (godAdmin || role === "admin" || role === "owner") return true;
  return grants.some(
    (g) => (g.key === "settings_company" || g.key === "organization") && g.canEdit
  );
}

function canViewClientPortalSettings(grants: SessionGrants, role: string, godAdmin: boolean): boolean {
  if (godAdmin || role === "admin" || role === "owner") return true;
  return grants.some(
    (g) => (g.key === "settings_company" || g.key === "organization") && (g.canView || g.canEdit)
  );
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ clientId: string }> }
) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    if (auth.role === "client_portal" || auth.role === "facility_manager") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { clientId: rawClientId } = await context.params;
    const clientIdCheck = parseRequiredUuid(rawClientId, "client");
    if (!clientIdCheck.ok) {
      return NextResponse.json({ error: clientIdCheck.error }, { status: 400 });
    }
    const clientId = clientIdCheck.value;

    const sb = createServiceRoleClient();
    if (!sb) return NextResponse.json({ error: "Service unavailable" }, { status: 503 });

    const tenantId = await resolveEffectiveAdminTenantId(sb, auth);
    if (!tenantId) return NextResponse.json({ error: "Tenant unavailable" }, { status: 403 });

    const editionDenied = await requireStaffingEdition(sb, tenantId);
    if (editionDenied) return editionDenied;

    const access = await loadSessionGrants({ user: auth.authUser });
    if (!access.ok || !canViewClientPortalSettings(access.grants, auth.role, access.godAdmin)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { data: client, error: clientError } = await sb
      .from("clients")
      .select("id,company_name")
      .eq("tenant_id", tenantId)
      .eq("id", clientId)
      .maybeSingle();
    if (clientError) throw clientError;
    if (!client) return NextResponse.json({ error: "Client not found" }, { status: 404 });

    const [permissions, audit, facilitiesResult, users] = await Promise.all([
      loadClientPortalPermissions(sb, tenantId, clientId),
      loadClientPermissionAudit(sb, tenantId, clientId),
      sb
        .from("facility")
        .select("id,name")
        .eq("tenant_id", tenantId)
        .eq("client_id", clientId)
        .is("archived_at", null)
        .order("name", { ascending: true }),
      loadClientPortalUsers(sb, tenantId, clientId),
    ]);
    const locations = (facilitiesResult.data ?? []) as Array<{ id: string; name: string }>;
    const departmentOptions = await loadClientDepartmentsForFacilities(
      sb,
      tenantId,
      locations.map((l) => l.id),
      []
    );
    const departments = [...new Map(departmentOptions.map((d) => [d.id, { id: d.id, name: d.name }])).values()];

    return NextResponse.json({
      client: { id: client.id, name: client.company_name },
      locations,
      permissions,
      preset: detectClientPermissionPreset(permissions),
      canEdit: canManageClientPortal(access.grants, auth.role, access.godAdmin),
      audit,
      users,
      departments,
    });
  } catch (error) {
    console.error("[admin/clients/portal-permissions GET]", error);
    return NextResponse.json({ error: "Failed to load client portal permissions." }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ clientId: string }> }
) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    if (auth.role === "client_portal" || auth.role === "facility_manager") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { clientId: rawClientId } = await context.params;
    const clientIdCheck = parseRequiredUuid(rawClientId, "client");
    if (!clientIdCheck.ok) {
      return NextResponse.json({ error: clientIdCheck.error }, { status: 400 });
    }
    const clientId = clientIdCheck.value;

    const sb = createServiceRoleClient();
    if (!sb) return NextResponse.json({ error: "Service unavailable" }, { status: 503 });

    const tenantId = await resolveEffectiveAdminTenantId(sb, auth);
    if (!tenantId) return NextResponse.json({ error: "Tenant unavailable" }, { status: 403 });

    const editionDenied = await requireStaffingEdition(sb, tenantId);
    if (editionDenied) return editionDenied;

    const access = await loadSessionGrants({ user: auth.authUser });
    if (!access.ok || !canManageClientPortal(access.grants, auth.role, access.godAdmin)) {
      return NextResponse.json({ error: "You do not have permission to manage client portal permissions." }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const parsed = clientPortalPermissionsInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid client portal permissions payload." }, { status: 400 });
    }

    const { data: client, error: clientError } = await sb
      .from("clients")
      .select("id,company_name")
      .eq("tenant_id", tenantId)
      .eq("id", clientId)
      .maybeSingle();
    if (clientError) throw clientError;
    if (!client) return NextResponse.json({ error: "Client not found" }, { status: 404 });

    const actorName =
      (typeof auth.authUser.user_metadata?.full_name === "string" && auth.authUser.user_metadata.full_name.trim()) ||
      auth.email ||
      "Agency Admin";

    const result = await upsertClientPortalPermissions(sb, {
      tenantId,
      clientId,
      actorUserId: auth.userId,
      actorName,
      permissions: parsed.data,
    });

    return NextResponse.json({
      client: { id: client.id, name: client.company_name },
      permissions: result.permissions,
      preset: detectClientPermissionPreset(result.permissions),
      audit: result.audit,
    });
  } catch (error) {
    console.error("[admin/clients/portal-permissions PUT]", error);
    return NextResponse.json({ error: "Failed to save client portal permissions." }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ clientId: string }> }
) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    if (auth.role === "client_portal" || auth.role === "facility_manager") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { clientId: rawClientId } = await context.params;
    const clientIdCheck = parseRequiredUuid(rawClientId, "client");
    if (!clientIdCheck.ok) {
      return NextResponse.json({ error: clientIdCheck.error }, { status: 400 });
    }
    const clientId = clientIdCheck.value;

    const sb = createServiceRoleClient();
    if (!sb) return NextResponse.json({ error: "Service unavailable" }, { status: 503 });

    const tenantId = await resolveEffectiveAdminTenantId(sb, auth);
    if (!tenantId) return NextResponse.json({ error: "Tenant unavailable" }, { status: 403 });

    const editionDenied = await requireStaffingEdition(sb, tenantId);
    if (editionDenied) return editionDenied;

    const access = await loadSessionGrants({ user: auth.authUser });
    if (!access.ok || !canManageClientPortal(access.grants, auth.role, access.godAdmin)) {
      return NextResponse.json({ error: "You do not have permission to manage client portal users." }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const parsed = clientPortalUserScopeInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid client user access payload." }, { status: 400 });
    }

    const { data: client, error: clientError } = await sb
      .from("clients")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("id", clientId)
      .maybeSingle();
    if (clientError) throw clientError;
    if (!client) return NextResponse.json({ error: "Client not found" }, { status: 404 });

    const actorName =
      (typeof auth.authUser.user_metadata?.full_name === "string" && auth.authUser.user_metadata.full_name.trim()) ||
      auth.email ||
      "Agency Admin";

    const users = await updateClientPortalUserScope(sb, {
      tenantId,
      clientId,
      actorUserId: auth.userId,
      actorName,
      userId: parsed.data.userId,
      portalRole: parsed.data.portalRole,
      departmentIds: parsed.data.departmentIds,
    });
    const audit = await loadClientPermissionAudit(sb, tenantId, clientId);

    return NextResponse.json({ users, audit });
  } catch (error) {
    if (error instanceof ClientPortalScopeError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[admin/clients/portal-permissions PATCH]", error);
    return NextResponse.json({ error: "Failed to save client user access." }, { status: 500 });
  }
}
