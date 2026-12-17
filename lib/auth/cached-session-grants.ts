import "server-only";

import { cookies } from "next/headers";
import { cache } from "react";
import { NextResponse } from "next/server";
import type { StaffAccessRecord } from "@/lib/admin/staff-access-cache";
import { getCachedStaffApiSession, getCachedStaffTenantScope } from "@/lib/auth/cached-staff-auth";
import { loadSessionGrants } from "@/lib/auth/module-access.server";
import { resolveExternalUserAccess } from "@/lib/auth/external-users";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { parseEdition, type Edition } from "@/lib/tenant/edition-features";
import { getTenantCategory } from "@/lib/tenant/tenant-category";
import { ONBOARDING_TENANT_SLUG_COOKIE } from "@/lib/tenant/constants";
import { rethrowDynamicServerUsage } from "@/lib/auth/dynamic-server-usage";

async function resolveViewerEdition(tenantId: string | null): Promise<Edition | null> {
  if (!tenantId) return null;
  const supabase = createServiceRoleClient();
  if (!supabase) return null;
  try {
    const category = await getTenantCategory(supabase, tenantId);
    return parseEdition(category.toLowerCase());
  } catch (error) {
    console.warn("[staff-access] edition lookup failed", error);
    return null;
  }
}

async function loadViewerStaffAccess(): Promise<StaffAccessRecord | null> {
  const auth = await getCachedStaffApiSession();
  if (auth instanceof NextResponse) return null;

  const jar = await cookies();
  const scopePromise = getCachedStaffTenantScope(auth.authUser);
  const editionPromise = scopePromise.then(scope => scope.mode === "scoped" ? resolveViewerEdition(scope.tenantId) : null);
  const [result, scope, edition] = await Promise.all([
    loadSessionGrants({ user: auth.authUser, tenantSlug: jar.get(ONBOARDING_TENANT_SLUG_COOKIE)?.value ?? null }),
    scopePromise,
    editionPromise,
  ]);
  if (!result.ok) return null;
  const tenantId = scope.mode === "scoped" ? scope.tenantId : "all";
  const [externalMfaRequired] = await Promise.all([
    (async () => {
      if (scope.mode !== "scoped" || result.godAdmin) return false;
      const supabase = createServiceRoleClient();
      if (!supabase) return false;
      const extAccess = await resolveExternalUserAccess(supabase, scope.tenantId, auth.userId).catch(() => ({ isExternal: false as const }));
      return extAccess.isExternal;
    })(),
  ]);
  return {
    tenantId,
    godAdmin: result.godAdmin,
    grants: result.grants,
    viewKeys: result.grants.filter((grant) => grant.canView).map((grant) => grant.key),
    edition,
    ...(externalMfaRequired ? { externalMfaRequired: true } : {}),
  };
}

/**
 * Grants for the signed-in viewer, deduped within one render.
 * Reads the same session and grant loader as `/api/admin/access`. Does not accept a client tenant id.
 */
export const getCachedStaffAccessSeed = cache(async (): Promise<StaffAccessRecord | null> => {
  try {
    return await loadViewerStaffAccess();
  } catch (error) {
    rethrowDynamicServerUsage(error);
    console.error("[staff-access] seed failed", error);
    return null;
  }
});

/** Fresh grants after a role write. Bypasses the per-request seed cache so the save response is current. */
export async function loadFreshViewerStaffAccess(): Promise<StaffAccessRecord | null> {
  try {
    return await loadViewerStaffAccess();
  } catch (error) {
    rethrowDynamicServerUsage(error);
    console.error("[staff-access] refresh failed", error);
    return null;
  }
}
