import { isFacilityPortalRole } from "@/lib/auth/app-role";
import { clientResourceForPath } from "@/lib/facilities/client-permissions";
import type { User } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isPortalRole } from "@/lib/auth/app-role";
import { facilityManagerPathAllows } from "@/lib/facilities/manager-path-access";
import { isGodAdminUser } from "@/lib/auth/god-admin";
import {
  GOD_ADMIN_API_PREFIXES,
  SHELL_API_PREFIXES,
  actionForMethod,
  canonicalStaffApiPath,
  grantAllows,
  matchPrefixedKey,
  matchPrefixedKeys,
  pathMatchesPrefix,
  SMB_GATED_PERMISSION_RESOURCES,
  type PermissionAction,
  type StoredGrant,
} from "@/lib/auth/permission-catalog";
import { noteServerTimingTenant, timeSpan } from "@/lib/perf/server-timing";
import { resolveExternalUserAccess, recordExternalUserAudit } from "@/lib/auth/external-users";
import { createClient as createSsrClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { EDITION_GATED_DETAIL, getTenantEdition, isStaffingOnlyPath } from "@/lib/tenant/smb-gating";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type AccessDenialCode = "not_staff" | "denied" | "unavailable" | "unmapped" | "edition_gated";

export type AccessDecision =
  | { ok: true }
  | {
      ok: false;
      status: 401 | 403;
      error: "Unauthorized" | "Forbidden";
      detail: string;
      code: AccessDenialCode;
    };

type ResourceRow = {
  key: string;
  page_prefixes: string[] | null;
  api_prefixes: string[] | null;
  always_granted: boolean | null;
};

type AliasRow = {
  key: string;
  storage_key: string;
  aliases: string[] | null;
};

function forbidden(detail: string, code: AccessDenialCode = "denied"): Extract<AccessDecision, { ok: false }> {
  return { ok: false, status: 403, error: "Forbidden", detail, code };
}

function normalizeId(value: string | null | undefined): string | null {
  const token = value?.trim().toLowerCase() ?? "";
  return UUID_RE.test(token) ? token : null;
}

function sameId(left: string | null, right: string | null): boolean {
  return Boolean(left && right && left === right);
}

async function userIsGodAdmin(supabase: SupabaseClient, user: User): Promise<boolean | "error"> {
  if (isGodAdminUser(user)) return true;
  const { data, error } = await timeSpan("db-users-god", () =>
    supabase.from("users").select("god_admin").eq("id", user.id).maybeSingle(),
  );
  if (error) return "error";
  return (data as { god_admin?: boolean } | null)?.god_admin === true;
}

async function loadResources(supabase: SupabaseClient): Promise<ResourceRow[] | null> {
  const { data, error } = await timeSpan("db-permission-resources", () =>
    supabase
      .from("permission_resources")
      .select("key, page_prefixes, api_prefixes, always_granted")
      .order("sort_order", { ascending: true }),
  );
  if (error || !data?.length) return null;
  return data as ResourceRow[];
}

function classifyLoaded(pathname: string, resources: ResourceRow[]): {
  kind: "shell" | "god_only" | "resource" | "unmapped";
  resourceKey?: string;
  resourceKeys?: string[];
  alwaysGranted?: boolean;
} {
  const path = canonicalStaffApiPath(pathname.split("?")[0] || "/");
  if (GOD_ADMIN_API_PREFIXES.some((prefix) => pathMatchesPrefix(path, prefix))) return { kind: "god_only" };
  if (SHELL_API_PREFIXES.some((prefix) => pathMatchesPrefix(path, prefix))) return { kind: "shell" };
  const entries = resources.map((resource) => ({
    key: resource.key,
    prefixes: path.startsWith("/api/") ? (resource.api_prefixes ?? []) : (resource.page_prefixes ?? []),
  }));
  const resourceKeys = matchPrefixedKeys(path, entries);
  if (resourceKeys.length === 0) return { kind: "unmapped" };
  const matched = resourceKeys
    .map((key) => resources.find((resource) => resource.key === key))
    .filter((row): row is ResourceRow => Boolean(row));
  return {
    kind: "resource",
    resourceKey: matched[0]?.key ?? matchPrefixedKey(path, entries) ?? undefined,
    resourceKeys: matched.map((row) => row.key),
    alwaysGranted: matched.some((row) => row.always_granted === true),
  };
}

async function loadRequestedTenantId(supabase: SupabaseClient, slug: string): Promise<string | null> {
  const safeSlug = slug.trim().toLowerCase();
  if (!/^[a-z0-9-]{2,63}$/.test(safeSlug)) return null;
    const { data, error } = await timeSpan("db-tenants", () =>
      supabase
        .from("tenants")
        .select("id")
        .or(`slug.eq.${safeSlug},subdomain.eq.${safeSlug}`)
        .eq("is_active", true)
        .maybeSingle(),
    );
    if (error) return null;
    return normalizeId((data as { id?: string } | null)?.id ?? null);
}

async function resolveTenantId(
  supabase: SupabaseClient,
  user: User,
  tenantSlug: string | null,
  profileTenantId: string | null,
  preloadedTenantId?: string | null
): Promise<string | null> {
  const slug = tenantSlug?.trim().toLowerCase() ?? "";
  const safeSlug = /^[a-z0-9-]{2,63}$/.test(slug) ? slug : "";
  if (slug && !safeSlug) return null;
  if (safeSlug) {
    const fromSlug = preloadedTenantId === undefined
      ? await loadRequestedTenantId(supabase, safeSlug)
      : preloadedTenantId;
    if (fromSlug && (sameId(profileTenantId, fromSlug))) {
      noteServerTimingTenant(fromSlug);
      return fromSlug;
    }
    if (fromSlug) {
      const { data: memberships, error: memberError } = await timeSpan("db-user-roles-member", () =>
        supabase
          .from("user_roles")
          .select("tenant_id, role, is_active")
          .eq("user_id", user.id)
          .eq("tenant_id", fromSlug),
      );
      if (memberError) return null;
      const member = (memberships ?? []).some((row: { role?: string | null; is_active?: boolean | null }) => {
        return row.is_active !== false && typeof row.role === "string" && row.role.trim().length > 0;
      });
      if (member) {
        noteServerTimingTenant(fromSlug);
        return fromSlug;
      }
    }
    return null;
  }
  const resolved = profileTenantId;
  noteServerTimingTenant(resolved);
  return resolved;
}

function canonicalRoleKey(raw: string | null | undefined, aliases: AliasRow[], tenantRoleKeys: Set<string>): string | null {
  if (typeof raw !== "string") return null;
  const token = raw.trim().toLowerCase();
  if (!token || isPortalRole(token)) return null;
  if (tenantRoleKeys.has(token)) return token;
  const match = aliases.find(
    (row) =>
      row.key === token ||
      row.storage_key === token ||
      (Array.isArray(row.aliases) && row.aliases.map((alias) => alias.toLowerCase()).includes(token))
  );
  return match?.key ?? null;
}

type ResourceGrantRow = { role_key: string; resource_key: string; can_view?: boolean; can_edit?: boolean; can_delete?: boolean };

/** Fetch only this tenant's classified resources while its role is being resolved. */
async function loadResourceGrants(supabase: SupabaseClient, tenantId: string, resourceKeys: string[]): Promise<{ rows: ResourceGrantRow[]; truncated: boolean } | "error"> {
  if (!resourceKeys.length) return { rows: [], truncated: false };
  const { data, error, count } = await timeSpan("db-grant", () => supabase
    .from("tenant_role_permissions")
    .select("role_key, resource_key, can_view, can_edit, can_delete", { count: "exact" })
    .eq("tenant_id", tenantId)
    .in("resource_key", resourceKeys));
  const rows = (data ?? []) as ResourceGrantRow[];
  return error ? "error" : { rows, truncated: count == null || count > rows.length };
}

/** Large catalogs may exceed the Data API row limit; preserve the precise role/resource lookup. */
async function loadGrant(supabase: SupabaseClient, tenantId: string, roleKey: string, resourceKey: string): Promise<StoredGrant | null | "error"> {
  const { data, error } = await timeSpan("db-grant", () => supabase.from("tenant_role_permissions")
    .select("can_view, can_edit, can_delete").eq("tenant_id", tenantId)
    .eq("role_key", roleKey).eq("resource_key", resourceKey).maybeSingle());
  if (error) return "error";
  if (!data) return null;
  return { canView: data.can_view === true, canEdit: data.can_edit === true, canDelete: data.can_delete === true };
}

export async function authorizeStaffHttpAccess(input: {
  user: User;
  pathname: string;
  method: string;
  tenantSlug?: string | null;
  viewAsTenantId?: string | null;
}): Promise<AccessDecision> {
  return timeSpan("authz", () => authorizeStaffHttpAccessUncached(input));
}

async function authorizeStaffHttpAccessUncached(input: {
  user: User;
  pathname: string;
  method: string;
  tenantSlug?: string | null;
  viewAsTenantId?: string | null;
}): Promise<AccessDecision> {
  const supabase = createServiceRoleClient();
  if (!supabase) return forbidden("Permission data unavailable", "unavailable");

  const [godAdmin, { data: profile, error: profileError }, resources, requestedTenantId] = await Promise.all([
    userIsGodAdmin(supabase, input.user),
    timeSpan("db-users-profile", () =>
      supabase.from("users").select("tenant_id, role, is_active").eq("id", input.user.id).maybeSingle(),
    ),
    loadResources(supabase),
    input.tenantSlug?.trim() ? loadRequestedTenantId(supabase, input.tenantSlug).catch(() => null) : Promise.resolve(undefined),
  ]);
  if (godAdmin === "error") return forbidden("Permission data unavailable", "unavailable");
  if (godAdmin) return { ok: true };
  if (profileError) return forbidden("Permission data unavailable", "unavailable");
  const profileRow = profile as { tenant_id?: string | null; role?: string | null; is_active?: boolean | null } | null;
  if (profileRow?.is_active === false) return forbidden("This account has been disabled.");

  if (!resources) return forbidden("Permission data unavailable", "unavailable");

  const classified = classifyLoaded(input.pathname, resources);
  if (classified.kind === "god_only") return forbidden("Insufficient permission");

  const tenantId = await resolveTenantId(
    supabase,
    input.user,
    input.tenantSlug ?? null,
    normalizeId(profileRow?.tenant_id ?? null),
    requestedTenantId
  );
  if (!tenantId) return forbidden("Insufficient permission");

  const matchedResourceKeys =
    classified.kind === "resource"
      ? (classified.resourceKeys?.length ? classified.resourceKeys : [classified.resourceKey].filter(Boolean))
      : [];

  const [{ data: aliasData, error: aliasError }, { data: roleData, error: roleError }, { data: membership, error: membershipError }, edition, externalAccess, resourceGrants] =
    await Promise.all([
      timeSpan("db-staff-roles", () =>
        supabase.from("staff_roles").select("key, storage_key, aliases").eq("is_active", true),
      ),
      timeSpan("db-tenant-roles", () => supabase.from("tenant_roles").select("role_key").eq("tenant_id", tenantId)),
      timeSpan("db-user-roles", () =>
        supabase
          .from("user_roles")
          .select("role, is_active")
          .eq("user_id", input.user.id)
          .eq("tenant_id", tenantId)
          .maybeSingle(),
      ),
      getTenantEdition(supabase, tenantId).catch(() => null),
      resolveExternalUserAccess(supabase, tenantId, input.user.id).catch(() => ({ isExternal: false as const })),
      classified.kind === "resource" && !classified.alwaysGranted
        ? loadResourceGrants(supabase, tenantId, matchedResourceKeys.map((key) => key ?? "").filter(Boolean))
        : Promise.resolve({ rows: [] as ResourceGrantRow[], truncated: false }),
    ]);
  if (isStaffingOnlyPath(input.pathname)) {
    if (edition === "smb") {
      return forbidden(EDITION_GATED_DETAIL, "edition_gated");
    }
  }
  if (
    edition === "smb" &&
    classified.kind === "resource" &&
    matchedResourceKeys.length > 0 &&
    matchedResourceKeys.every((key) => SMB_GATED_PERMISSION_RESOURCES.has(key ?? ""))
  ) {
    return forbidden(EDITION_GATED_DETAIL, "edition_gated");
  }

  if (aliasError || roleError || membershipError) return forbidden("Permission data unavailable", "unavailable");

  const tenantRoleKeys = new Set(
    ((roleData ?? []) as { role_key?: string }[]).map((row) => String(row.role_key ?? "").toLowerCase()).filter(Boolean)
  );
  if ((membership as { is_active?: boolean } | null)?.is_active === false) return forbidden("Membership disabled", "not_staff");
  const membershipRole = (membership as { role?: string | null; is_active?: boolean | null } | null)?.is_active === false
    ? null
    : (membership as { role?: string | null } | null)?.role;
  const rawRole = membershipRole ?? (sameId(normalizeId(profileRow?.tenant_id ?? null), tenantId) ? profileRow?.role : null);
  const roleKey = canonicalRoleKey(rawRole, (aliasData ?? []) as AliasRow[], tenantRoleKeys);
  if (!roleKey || !tenantRoleKeys.has(roleKey)) return forbidden("Insufficient permission", "not_staff");

  if (externalAccess.isExternal) {
    if (externalAccess.expired) {
      return forbidden("Your external partner access has expired.", "not_staff");
    }
    const normPath = input.pathname.split("?")[0]?.trim() || "/";
    const mfaExemptPath =
      normPath === "/api/admin/access" ||
      normPath.startsWith("/api/admin/profile") ||
      normPath.startsWith("/api/auth");
    if (!mfaExemptPath) {
      let mfaVerifiedSession = false;
      try {
        const ssr = await createSsrClient();
        const { data: aalData } = await ssr.auth.mfa.getAuthenticatorAssuranceLevel();
        mfaVerifiedSession = aalData?.currentLevel === "aal2";
      } catch {
        const factors = (input.user as { factors?: Array<{ factor_type?: string; status?: string }> }).factors;
        mfaVerifiedSession =
          Array.isArray(factors) &&
          factors.some((factor) => factor.factor_type === "totp" && factor.status === "verified");
      }
      if (!mfaVerifiedSession) {
        return forbidden("Multi-factor authentication is required for external partner accounts.", "denied");
      }
    }
  }

  if (isFacilityPortalRole(roleKey)) {
    if (!facilityManagerPathAllows(input.pathname, input.method, roleKey)) return forbidden("Facility access only");
    const clientResource=roleKey === "client_admin" ? clientResourceForPath(input.pathname) : null;
    if(clientResource){const grant=await loadGrant(supabase,tenantId,roleKey,clientResource.key);
      if(grant==="error" || !grantAllows(grant,clientResource.action ?? actionForMethod(input.method))) return forbidden("Client feature access denied");}
    return {ok:true};
  }
  if (classified.kind === "unmapped") return forbidden("Resource unavailable", "unmapped");

  const allowDecision = (): AccessDecision => ({ ok: true });
  let allowedResourceKey = classified.resourceKey ?? "api_endpoint";
  const auditExternalIfNeeded = () => {
    if (!externalAccess.isExternal) return;
    const isMutation = input.method.toUpperCase() !== "GET" && input.method.toUpperCase() !== "HEAD";
    const isExport = /export|download|csv|pdf/i.test(input.pathname);
    if (!isMutation && !isExport) return;
    void recordExternalUserAudit(supabase, {
      tenantId,
      actorUserId: input.user.id,
      action: isExport ? "external_user.export" : `external_user.${input.method.toLowerCase()}`,
      entityType: allowedResourceKey,
      access: externalAccess,
      details: { pathname: input.pathname, method: input.method },
    });
  };

  if (classified.kind === "shell" || classified.alwaysGranted) {
    auditExternalIfNeeded();
    return allowDecision();
  }

  const action: PermissionAction = actionForMethod(input.method);
  const grantKeys =
    edition === "smb"
      ? matchedResourceKeys.filter((key) => key && !SMB_GATED_PERMISSION_RESOURCES.has(key))
      : matchedResourceKeys;
  if (resourceGrants === "error") return forbidden("Permission data unavailable", "unavailable");
  const grants = await Promise.all(grantKeys.map(async (key) => {
    if (resourceGrants.truncated) return { key: key ?? "", grant: await loadGrant(supabase, tenantId, roleKey, key ?? "") };
    // The batch includes other roles: only the verified, active membership's canonical role can authorize.
    const matches = resourceGrants.rows.filter((row) => row.role_key === roleKey && row.resource_key === key);
    const row = matches[0];
    const grant = matches.length > 1 ? "error" as const : row ? {
      canView: row.can_view === true, canEdit: row.can_edit === true, canDelete: row.can_delete === true,
    } : null;
    return { key: key ?? "", grant };
  }));
  if (grants.some((row) => row.grant === "error")) return forbidden("Permission data unavailable", "unavailable");
  const allowed = grants.find((row) => row.grant !== "error" && grantAllows(row.grant, action));
  if (!allowed) return forbidden("Insufficient permission");
  allowedResourceKey = allowed.key || allowedResourceKey;
  auditExternalIfNeeded();
  return allowDecision();
}

/** Grants for the signed-in user. Tenant and role come from the server session, not the client. */
export async function loadSessionGrants(input: {
  user: User;
  tenantSlug?: string | null;
}): Promise<
  | { ok: true; godAdmin: boolean; grants: Array<{ key: string } & StoredGrant> }
  | Extract<AccessDecision, { ok: false }>
> {
  const supabase = createServiceRoleClient();
  if (!supabase) return forbidden("Permission data unavailable", "unavailable");

  const [godAdmin, resources, opened, { data: profile, error: profileError }, requestedTenantId] = await Promise.all([
    userIsGodAdmin(supabase, input.user),
    loadResources(supabase),
    authorizeStaffHttpAccess({ user: input.user, pathname: "/api/admin/access", method: "GET", tenantSlug: input.tenantSlug }),
    timeSpan("db-users-profile", () => supabase.from("users").select("tenant_id, role").eq("id", input.user.id).maybeSingle()),
    input.tenantSlug?.trim() ? loadRequestedTenantId(supabase, input.tenantSlug).catch(() => null) : Promise.resolve(undefined),
  ]);
  if (godAdmin === "error") return forbidden("Permission data unavailable", "unavailable");
  if (!resources) return forbidden("Permission data unavailable", "unavailable");
  if (godAdmin) {
    return {
      ok: true,
      godAdmin: true,
      grants: resources.map((resource) => ({
        key: resource.key,
        canView: true,
        canEdit: true,
        canDelete: true,
      })),
    };
  }

  if (!opened.ok) return opened;

  if (profileError) return forbidden("Permission data unavailable", "unavailable");
  const profileRow = profile as { tenant_id?: string | null; role?: string | null } | null;
  const tenantId = await resolveTenantId(
    supabase,
    input.user,
    input.tenantSlug ?? null,
    normalizeId(profileRow?.tenant_id ?? null),
    requestedTenantId
  );
  if (!tenantId) return forbidden("Insufficient permission");

  const [{ data: aliasData, error: aliasError }, { data: roleData, error: roleError }, { data: membership, error: membershipError }, edition] =
    await Promise.all([
      timeSpan("db-staff-roles", () =>
        supabase.from("staff_roles").select("key, storage_key, aliases").eq("is_active", true),
      ),
      timeSpan("db-tenant-roles", () => supabase.from("tenant_roles").select("role_key").eq("tenant_id", tenantId)),
      timeSpan("db-user-roles", () =>
        supabase
          .from("user_roles")
          .select("role, is_active")
          .eq("user_id", input.user.id)
          .eq("tenant_id", tenantId)
          .maybeSingle(),
      ),
      getTenantEdition(supabase, tenantId).catch(() => null),
    ]);
  if (aliasError || roleError || membershipError) return forbidden("Permission data unavailable", "unavailable");

  const tenantRoleKeys = new Set(
    ((roleData ?? []) as { role_key?: string }[]).map((row) => String(row.role_key ?? "").toLowerCase()).filter(Boolean)
  );
  if ((membership as { is_active?: boolean } | null)?.is_active === false) return forbidden("Membership disabled", "not_staff");
  const membershipRole =
    (membership as { is_active?: boolean | null } | null)?.is_active === false
      ? null
      : (membership as { role?: string | null } | null)?.role;
  const roleKey = canonicalRoleKey(
    membershipRole ?? (sameId(normalizeId(profileRow?.tenant_id ?? null), tenantId) ? profileRow?.role : null),
    (aliasData ?? []) as AliasRow[],
    tenantRoleKeys
  );
  if (!roleKey) return forbidden("Insufficient permission", "not_staff");

  const { data: ownGrants, error: ownError } = await timeSpan("db-grants", () =>
    supabase
      .from("tenant_role_permissions")
      .select("resource_key, can_view, can_edit, can_delete")
      .eq("tenant_id", tenantId)
      .eq("role_key", roleKey),
  );
  if (ownError) return forbidden("Permission data unavailable", "unavailable");

  const grantMap = new Map(
    ((ownGrants ?? []) as { resource_key: string; can_view?: boolean; can_edit?: boolean; can_delete?: boolean }[]).map(
      (row) => [row.resource_key, row]
    )
  );

  return {
    ok: true,
    godAdmin: false,
    grants: resources.map((resource) => {
      if (isFacilityPortalRole(roleKey) && (roleKey !== "client_admin" || !resource.key.startsWith("client_"))) return { key: resource.key, canView: false, canEdit: false, canDelete: false };
      if (edition === "smb" && SMB_GATED_PERMISSION_RESOURCES.has(resource.key)) {
        return { key: resource.key, canView: false, canEdit: false, canDelete: false };
      }
      if (resource.always_granted) return { key: resource.key, canView: true, canEdit: true, canDelete: true };
      const row = grantMap.get(resource.key);
      return {
        key: resource.key,
        canView: row?.can_view === true,
        canEdit: row?.can_edit === true,
        canDelete: row?.can_delete === true,
      };
    }),
  };
}
