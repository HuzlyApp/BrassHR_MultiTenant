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
  if (isGodAdminUser(user) || identityPaths.has(pathname) || facilityManagerPathAllows(pathname, method)) return null;
  const sb = createServiceRoleClient();
  if (!sb) return NextResponse.json({ error: "Authorization unavailable" }, { status: 503 });
  // Identity lookup across memberships is intentional: a suspended external account stays external.
  const [profile, membership] = await Promise.all([
    sb.from("users").select("role,god_admin").eq("id", user.id).maybeSingle(),
    sb.from("user_roles").select("user_id").eq("user_id", user.id).eq("role", "facility_manager").limit(1),
  ]);
  if (profile.error || membership.error) return NextResponse.json({ error: "Authorization unavailable" }, { status: 503 });
  if (!profile.data?.god_admin && (profile.data?.role === "facility_manager" || membership.data?.length)) {
    return NextResponse.json({ error: "Facility access only" }, { status: 403 });
  }
  return null;
}
