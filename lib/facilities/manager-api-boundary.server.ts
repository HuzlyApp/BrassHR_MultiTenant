import { isFacilityPortalRole } from "@/lib/auth/app-role";
import type { User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { facilityManagerPathAllows } from "./manager-path-access";
import { isGodAdminUser } from "@/lib/auth/god-admin";

const identityPaths = new Set([
  "/api/auth/god-admin", "/api/auth/login-otp/send", "/api/auth/login-otp/verify",
  "/api/auth/login-otp/assert-verified", "/api/auth/login-otp/bind-session", "/api/auth/oauth/bind-session", "/api/auth/password-setup-complete",
  "/api/auth/recruiter-onboarding-status", "/api/auth/session-activity", "/api/tenant-branding", "/api/tenant-favicon",
  "/api/tenants/logo", "/api/tenants/favicon", "/api/tenants/background",
]);

/** Also guard legacy/public APIs that use a service client rather than staff-session helpers. */
export async function facilityManagerApiDenial(user: User, pathname: string, method: string) {
  if (isGodAdminUser(user) || identityPaths.has(pathname)) return null;
  const sb = createServiceRoleClient();
  if (!sb) return NextResponse.json({ error: "Authorization unavailable" }, { status: 503 });
  // Identity lookup across memberships is intentional: a suspended external account stays external.
  const [profile, membership] = await Promise.all([
    sb.from("users").select("role,god_admin").eq("id", user.id).maybeSingle(),
    sb.from("user_roles").select("role").eq("user_id", user.id).in("role", ["facility_manager", "client_portal", "client_admin"]),
  ]);
  if (profile.error || membership.error) return NextResponse.json({ error: "Authorization unavailable" }, { status: 503 });
  const externalRole = isFacilityPortalRole(profile.data?.role) ? profile.data?.role
    : membership.data?.find(row => isFacilityPortalRole(row.role))?.role;
  if (!profile.data?.god_admin && externalRole) {
    return facilityManagerPathAllows(pathname, method, externalRole) ? null
      : NextResponse.json({ error: "Facility access only" }, { status: 403 });
  }
  return null;
}
