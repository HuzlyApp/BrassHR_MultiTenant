import type { Metadata } from "next";
import type { ReactNode } from "react";
import { cookies, headers } from "next/headers";
import AdminRecruiterShell from "@/app/admin_recruiter/AdminRecruiterShell";
import FacilityManagerShell from "@/app/admin_recruiter/my-facilities/FacilityManagerShell";
import { getCachedStaffApiSession } from "@/lib/auth/cached-staff-auth";
import { NextResponse } from "next/server";
import { getCachedStaffAccessSeed } from "@/lib/auth/cached-session-grants";
import { ONBOARDING_TENANT_SLUG_COOKIE } from "@/lib/tenant/constants";
import { loadAuthTenantBranding } from "@/lib/tenant/load-public-tenant-branding";
import { buildTenantDocumentMetadata } from "@/lib/tenant/tenant-document-metadata";

/** Staff pages read the session cookie, so they cannot be prerendered. */
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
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
  if (!(auth instanceof NextResponse) && auth.role === "facility_manager" && !auth.godAdmin) {
    return <FacilityManagerShell>{children}</FacilityManagerShell>;
  }
  const initialAccess = await getCachedStaffAccessSeed();
  return <AdminRecruiterShell initialAccess={initialAccess}>{children}</AdminRecruiterShell>;
}
