import { staffAccessRevision } from "@/lib/admin/staff-access-cache";
import { ApplicationCacheScope } from "@/lib/caching/application-query";
import { isFacilityPortalRole } from "@/lib/auth/app-role";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { cookies, headers } from "next/headers";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import AdminRecruiterShell from "@/app/admin_recruiter/AdminRecruiterShell";
import { getCachedStaffTenantScope } from "@/lib/auth/cached-staff-auth";
import { loadPublicTenantBranding } from "@/lib/tenant/load-public-tenant-branding";
import type { User } from "@supabase/supabase-js";
import { getCachedStaffApiSession } from "@/lib/auth/cached-staff-auth";
import { NextResponse } from "next/server";
import { getCachedStaffAccessSeed } from "@/lib/auth/cached-session-grants";
import { ONBOARDING_TENANT_SLUG_COOKIE } from "@/lib/tenant/constants";
import { loadAuthTenantBranding } from "@/lib/tenant/load-public-tenant-branding";
import { defaultTenantBranding } from "@/lib/tenant/tenant-branding";
import { buildTenantDocumentMetadata } from "@/lib/tenant/tenant-document-metadata";

/** Staff pages read the session cookie, so they cannot be prerendered. */
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const auth = await getCachedStaffApiSession();
  if (!(auth instanceof NextResponse)) {
    const scope = await getCachedStaffTenantScope(auth.authUser);
    const branding = scope.mode === "scoped"
      ? await loadPublicTenantBranding({ tenantId: scope.tenantId })
      : defaultTenantBranding();
    return buildTenantDocumentMetadata(branding);
  }
  const cookieStore = await cookies();
  const headerList = await headers();
  const branding = await loadAuthTenantBranding({
    headers: headerList,
    tenantSlugFromQuery: headerList.get("x-tenant-slug"),
    tenantSlugFromCookie: cookieStore.get(ONBOARDING_TENANT_SLUG_COOKIE)?.value ?? null,
  });
  return buildTenantDocumentMetadata(branding);
}

export default async function AdminRecruiterLayout({ children }: { children: ReactNode }) {
  const auth = await getCachedStaffApiSession();
  if (!(auth instanceof NextResponse) && isFacilityPortalRole(auth.role) && !auth.godAdmin) {
    const scope = await getCachedStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") return null;
    let branding = await loadPublicTenantBranding({ tenantId: scope.tenantId });
    if (["client_portal", "client_admin"].includes(auth.role)) {
      const sb = createServiceRoleClient();
      const result = sb ? await sb.rpc("facility_workspace", { p_actor: auth.userId, p_tenant: scope.tenantId, p_action: "view" }) : null;
      if (!result?.error && result?.data?.client?.name) branding = { ...branding, companyName: result.data.client.name };
    }
    const initialAccess = await getCachedStaffAccessSeed();
    const user: User = {
      id: auth.userId, email: auth.email ?? undefined, app_metadata: {}, aud: auth.authUser.aud, created_at: auth.authUser.created_at,
      user_metadata: { full_name: auth.authUser.user_metadata?.full_name, name: auth.authUser.user_metadata?.name },
    };
    return <AdminRecruiterShell initialAccess={initialAccess} initialAccessUserId={auth.userId} facilityManager={{ role: auth.role, branding, account: { user, profile: null, organization: null, settings: null, checklist: null } }}>{children}</AdminRecruiterShell>;
  }
  const [initialAccess, initialBranding] = await Promise.all([
    getCachedStaffAccessSeed(),
    (async () => {
      if (auth instanceof NextResponse) return undefined;
      const scope = await getCachedStaffTenantScope(auth.authUser);
      return scope.mode === "scoped" ? loadPublicTenantBranding({ tenantId: scope.tenantId }) : undefined;
    })(),
  ]);
  const cacheScope = !(auth instanceof NextResponse) && initialAccess ? { tenantId: initialAccess.tenantId, userId: auth.userId, role: auth.role, accessRevision: staffAccessRevision(initialAccess) } : null;
  return <AdminRecruiterShell initialAccess={initialAccess} initialAccessUserId={auth instanceof NextResponse ? undefined : auth.userId} initialBranding={initialBranding}><ApplicationCacheScope scope={cacheScope}>{children}</ApplicationCacheScope></AdminRecruiterShell>;
}
