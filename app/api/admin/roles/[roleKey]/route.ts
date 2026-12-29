import { NextResponse } from "next/server";
import { loadFreshViewerStaffAccess } from "@/lib/auth/cached-session-grants";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { requireUserManagement } from "@/lib/auth/user-management";
import { seededGrantForRole, SMB_GATED_PERMISSION_RESOURCES } from "@/lib/auth/permission-catalog";
import { parseRolePermissionGrants } from "@/lib/auth/parse-role-permissions";
import { resolveStaffTenantId } from "@/lib/jobs/tenant";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { loadStaffRoles, matchStaffRole } from "@/lib/admin/staff-roles";
import { isFacilityPortalRole } from "@/lib/auth/app-role";
import { isSmbTenant } from "@/lib/tenant/smb-gating";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ roleKey: string }> };

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

async function readPermissions(
  supabase: ReturnType<typeof createServiceRoleClient>,
  value: unknown,
  isAdmin: boolean,
  options?: { smb?: boolean; roleKey?: string }
) {
  if (!supabase) return null;
  const { data, error } = await supabase.from("permission_resources").select("key").eq("always_granted", false);
  if (error || !data?.length) return null;
  const allowed = new Set(
    (data as { key: string }[])
      .map((row) => row.key)
      .filter((key) => !options?.smb || !SMB_GATED_PERMISSION_RESOURCES.has(key))
  );
  // Missing keys use the seed matrix so a partial save cannot silently revoke
  // newly added resources as all-false. Always-granted / unknown keys are ignored.
  return parseRolePermissionGrants(value, allowed, (resourceKey) => {
    const seeded = seededGrantForRole(isAdmin, resourceKey, {
      roleKey: options?.roleKey,
      edition: options?.smb ? "smb" : "staffing",
    });
    return {
      canView: seeded?.canView === true,
      canEdit: seeded?.canEdit === true,
      canDelete: seeded?.canDelete === true,
    };
  });
}

export async function PATCH(request: Request, context: RouteContext) {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;
  const forbidden = await requireUserManagement(auth, "edit");
  if (forbidden) return forbidden;

  const supabase = createServiceRoleClient();
  if (!supabase) return NextResponse.json({ error: "Forbidden", detail: "Permission data unavailable" }, { status: 403 });
  const tenantId = await resolveStaffTenantId(supabase, auth);
  if (!tenantId) return NextResponse.json({ error: "Forbidden", detail: "Insufficient permission" }, { status: 403 });

  const { roleKey } = await context.params;
  const key = roleKey?.trim().toLowerCase() ?? "";
  const { data: existing, error: existingError } = await supabase
    .from("tenant_roles")
    .select("role_key, is_system, is_admin")
    .eq("tenant_id", tenantId)
    .eq("role_key", key)
    .maybeSingle();
  if (existingError) return NextResponse.json({ error: "Forbidden", detail: "Permission data unavailable" }, { status: 403 });
  if (!existing) return NextResponse.json({ error: "Role not found." }, { status: 404 });

  const smb = await isSmbTenant(supabase, tenantId).catch(() => false);
  if (smb && key !== "client_admin" && isFacilityPortalRole(key)) {
    return NextResponse.json({ error: "Role not found." }, { status: 404 });
  }

  const body = (await request.json().catch(() => null)) as {
    label?: unknown;
    description?: unknown;
    permissions?: unknown;
  } | null;
  if (smb && Array.isArray(body?.permissions)) {
    const requestedGated = (body.permissions as Array<Record<string, unknown>>).some((row) => {
      const resourceKey = typeof row?.resourceKey === "string" ? row.resourceKey.trim() : "";
      return (
        SMB_GATED_PERMISSION_RESOURCES.has(resourceKey) &&
        (row?.canView === true || row?.canEdit === true || row?.canDelete === true)
      );
    });
    if (requestedGated) {
      return NextResponse.json(
        { error: "Gated Staffing permissions cannot be granted in SMB Edition.", code: "EDITION_GATED" },
        { status: 403 }
      );
    }
  }

  if (key === "client_admin" && Array.isArray(body?.permissions) && body.permissions.some((value: unknown) => {
    const row = value as Record<string, unknown>;
    return row && typeof row.resourceKey === "string" && !row.resourceKey.startsWith("client_") &&
      (row.canView === true || row.canEdit === true || row.canDelete === true);
  })) return NextResponse.json({ error: "Client Admin permissions are limited to client portal features." }, { status: 400 });
  const label = cleanText(body?.label, 80);
  const description = cleanText(body?.description, 240);
  const role = existing as { is_admin?: boolean; is_system?: boolean };
  const parsedPermissions = await readPermissions(supabase, body?.permissions, role.is_admin === true, {
    smb,
    roleKey: key,
  });
  if (!label || !parsedPermissions) return NextResponse.json({ error: "Role details are invalid." }, { status: 400 });

  // Preserve hidden Staffing-only grants when saving in SMB so switching back to Staffing keeps them.
  let permissions = parsedPermissions;
  if (smb) {
    const { data: hiddenGrants } = await supabase
      .from("tenant_role_permissions")
      .select("resource_key, can_view, can_edit, can_delete")
      .eq("tenant_id", tenantId)
      .eq("role_key", key)
      .in("resource_key", [...SMB_GATED_PERMISSION_RESOURCES]);
    const preserved = ((hiddenGrants ?? []) as Array<{
      resource_key: string;
      can_view?: boolean;
      can_edit?: boolean;
      can_delete?: boolean;
    }>).map((row) => ({
      resourceKey: row.resource_key,
      canView: row.can_view === true,
      canEdit: row.can_edit === true,
      canDelete: row.can_delete === true,
    }));
    if (preserved.length > 0) {
      permissions = [...parsedPermissions, ...preserved];
    }
  }

  const company = permissions.find((permission) => permission.resourceKey === "settings_company");
  if (role.is_admin && role.is_system && (!company?.canView || !company.canEdit)) {
    return NextResponse.json(
      { error: "The admin role must keep access to edit company settings." },
      { status: 400 }
    );
  }

  const { error: saveError } = await supabase.rpc("update_tenant_role_permissions", {
    p_tenant_id: tenantId,
    p_role_key: key,
    p_label: label,
    p_description: description,
    p_permissions: permissions.map((permission) => ({ resource_key: permission.resourceKey,
      can_view: permission.canView, can_edit: permission.canEdit, can_delete: permission.canDelete })),
  });
  if (saveError) return NextResponse.json({ error: "Unable to save role permissions. Please try again." }, { status: 500 });

  const access = await loadFreshViewerStaffAccess();
  return NextResponse.json({ ok: true, ...(access ? { access } : {}) });
}

export async function DELETE(_request: Request, context: RouteContext) {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;
  const forbidden = await requireUserManagement(auth, "delete");
  if (forbidden) return forbidden;

  const supabase = createServiceRoleClient();
  if (!supabase) return NextResponse.json({ error: "Forbidden", detail: "Permission data unavailable" }, { status: 403 });
  const tenantId = await resolveStaffTenantId(supabase, auth);
  if (!tenantId) return NextResponse.json({ error: "Forbidden", detail: "Insufficient permission" }, { status: 403 });

  const { roleKey } = await context.params;
  const key = roleKey?.trim().toLowerCase() ?? "";
  const { data: existing, error: existingError } = await supabase
    .from("tenant_roles")
    .select("role_key, is_system")
    .eq("tenant_id", tenantId)
    .eq("role_key", key)
    .maybeSingle();
  if (existingError) return NextResponse.json({ error: "Forbidden", detail: "Permission data unavailable" }, { status: 403 });
  if (!existing) return NextResponse.json({ error: "Role not found." }, { status: 404 });
  const smb = await isSmbTenant(supabase, tenantId).catch(() => false);
  if (smb && key !== "client_admin" && isFacilityPortalRole(key)) {
    return NextResponse.json({ error: "Role not found." }, { status: 404 });
  }
  if ((existing as { is_system?: boolean }).is_system) {
    return NextResponse.json({ error: "System roles cannot be deleted." }, { status: 400 });
  }

  const catalog = await loadStaffRoles(supabase);
  const { data: members, error: memberError } = await supabase
    .from("user_roles")
    .select("role, is_active")
    .eq("tenant_id", tenantId);
  if (memberError) return NextResponse.json({ error: "Forbidden", detail: "Permission data unavailable" }, { status: 403 });
  const assigned = ((members ?? []) as { role?: string | null; is_active?: boolean | null }[]).some((row) => {
    if (row.is_active === false) return false;
    const matched = matchStaffRole(row.role, catalog);
    return (matched?.key ?? row.role?.trim().toLowerCase()) === key;
  });
  if (assigned) return NextResponse.json({ error: "Reassign users before deleting this role." }, { status: 409 });

  const { error } = await supabase.from("tenant_roles").delete().eq("tenant_id", tenantId).eq("role_key", key);
  if (error) return NextResponse.json({ error: "Forbidden", detail: "Permission data unavailable" }, { status: 403 });
  return NextResponse.json({ ok: true });
}
