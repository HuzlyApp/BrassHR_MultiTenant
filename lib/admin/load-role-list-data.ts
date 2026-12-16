import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadStaffRoles, matchStaffRole } from "@/lib/admin/staff-roles";
import { SMB_GATED_PERMISSION_RESOURCES, permissionResourceDisplayForEdition } from "@/lib/auth/permission-catalog";
import { omitFacilityPortalRolesForSmb } from "@/lib/auth/app-role";
import { isSmbTenant } from "@/lib/tenant/smb-gating";

async function countUsers(supabase: SupabaseClient, tenantId: string): Promise<Map<string, number> | null> {
  const [{ data: roles, error: roleError }, catalog] = await Promise.all([
    supabase.from("user_roles").select("role, is_active").eq("tenant_id", tenantId),
    loadStaffRoles(supabase).catch(() => null),
  ]);
  if (roleError || !catalog) return null;
  const counts = new Map<string, number>();
  for (const row of (roles ?? []) as { role?: string | null; is_active?: boolean | null }[]) {
    if (row.is_active === false) continue;
    const matched = matchStaffRole(row.role, catalog);
    const key = matched?.key ?? (typeof row.role === "string" ? row.role.trim().toLowerCase() : "");
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}


/** Call only after verifying the staff session and user-management view permission. */
export async function loadRoleListData(supabase: SupabaseClient, tenantId: string) {
  const [{ data: roles, error: roleError }, { data: resources, error: resourceError }, { data: grants, error: grantError }, counts, smb] =
    await Promise.all([
      supabase
        .from("tenant_roles")
        .select("role_key, label, description, is_system, is_admin")
        .eq("tenant_id", tenantId)
        .order("is_system", { ascending: false })
        .order("label", { ascending: true }),
      supabase
        .from("permission_resources")
        .select("key, label, description, kind, sort_order, always_granted")
        .eq("always_granted", false)
        .order("sort_order", { ascending: true }),
      supabase
        .from("tenant_role_permissions")
        .select("role_key, resource_key, can_view, can_edit, can_delete")
        .eq("tenant_id", tenantId),
      countUsers(supabase, tenantId),
      isSmbTenant(supabase, tenantId),
    ]);
  if (roleError || resourceError || grantError || !counts) {
    throw new Error("Permission data unavailable");
  }

  const permissionsByRole = new Map<string, Array<{ resourceKey: string; canView: boolean; canEdit: boolean; canDelete: boolean }>>();
  for (const row of (grants ?? []) as {
    role_key: string;
    resource_key: string;
    can_view?: boolean;
    can_edit?: boolean;
    can_delete?: boolean;
  }[]) {
    const list = permissionsByRole.get(row.role_key) ?? [];
    list.push({
      resourceKey: row.resource_key,
      canView: row.can_view === true,
      canEdit: row.can_edit === true,
      canDelete: row.can_delete === true,
    });
    permissionsByRole.set(row.role_key, list);
  }

  const edition = smb ? ("smb" as const) : ("staffing" as const);
  const visibleResources = ((resources ?? []) as {
    key: string;
    label: string;
    description?: string | null;
    kind: string;
    sort_order?: number;
  }[])
    .filter((resource) => !smb || !SMB_GATED_PERMISSION_RESOURCES.has(resource.key))
    .map((resource) =>
      permissionResourceDisplayForEdition(
        {
          key: resource.key,
          label: resource.label,
          description: resource.description ?? "",
          kind: resource.kind,
          sortOrder: Number(resource.sort_order ?? 0),
        },
        edition
      )
    );

  const listedRoles = omitFacilityPortalRolesForSmb(
    (roles ?? []) as {
      role_key: string;
      label: string;
      description?: string | null;
      is_system?: boolean;
      is_admin?: boolean;
    }[],
    smb
  );

  return {
    edition,
    roles: listedRoles.map((role) => ({
      roleKey: role.role_key,
      label: role.label,
      description: role.description ?? "",
      isSystem: role.is_system === true,
      isAdmin: role.is_admin === true,
      userCount: counts.get(role.role_key) ?? 0,
      permissions: (permissionsByRole.get(role.role_key) ?? []).filter(
        (permission) => !smb || !SMB_GATED_PERMISSION_RESOURCES.has(permission.resourceKey)
      ),
    })),
    resources: visibleResources,
  };
}
