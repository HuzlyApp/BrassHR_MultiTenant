import { facilityPortalHome } from "@/lib/auth/app-role";
import { NextResponse } from "next/server";
import { ADMIN_RECRUITER_HOME_ROUTE } from "@/app/admin_recruiter/components/sidebar-config";
import { ADMIN_LAUNCH_PAD_ROUTE } from "@/lib/signup/smb-post-signup";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveRecruiterRedirectUrl } from "@/lib/auth/recruiter-dashboard-redirect";
import { resolveRecruiterOnboardingStatus } from "@/lib/auth/recruiter-onboarding-status.server";
import { forwardedHostFromHeaders } from "@/lib/tenant/tenant-host-resolution";
import { ONBOARDING_TENANT_SLUG_COOKIE } from "@/lib/tenant/constants";

export async function GET(req: Request) {
  const auth = await requireStaffApiSession(req);
  if (auth instanceof NextResponse) return auth;

  const url = new URL(req.url);
  const tenantSlug = url.searchParams.get("tenant");
  const host = forwardedHostFromHeaders(req.headers);
  const protocolHeader = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  const protocol = protocolHeader === "http" ? "http" : "https";

  try {
    const status = await resolveRecruiterOnboardingStatus(auth.authUser, { tenantSlug });
    if (!status.validTenantAccess) {
      return NextResponse.json(
        {
          error: "Forbidden",
          detail: "This recruiter does not have access to the requested tenant.",
          requestedTenantId: status.requestedTenantId,
          activeTenantId: status.activeTenantId,
        },
        { status: 403 }
      );
    }

    // Preserve the signup destination through staff sign-in verification.
    const requestedDestination = url.searchParams.get("next");
    const portal = !status.godAdmin && facilityPortalHome(status.role);
    if (portal) {
      status.redirectTarget = portal;
    } else if (!status.godAdmin && status.tenantOnboardingCompleted && (requestedDestination === ADMIN_LAUNCH_PAD_ROUTE || requestedDestination === ADMIN_RECRUITER_HOME_ROUTE)) {
      status.redirectTarget = requestedDestination;
    }

    const redirectUrl = status.redirectTarget === ADMIN_LAUNCH_PAD_ROUTE
      ? ADMIN_LAUNCH_PAD_ROUTE
      : resolveRecruiterRedirectUrl({
          path: status.redirectTarget,
          tenantSubdomain: status.tenantSubdomain,
          currentHostname: host,
          protocol,
        });

    console.info("[recruiter-onboarding-status]", {
      userId: status.userId,
      role: status.role,
      activeTenantId: status.activeTenantId,
      requestedTenantId: status.requestedTenantId,
      tenantOnboardingCompleted: status.tenantOnboardingCompleted,
      tenantSubdomain: status.tenantSubdomain,
      redirectTarget: status.redirectTarget,
      redirectUrl,
      host,
    });

    const response = NextResponse.json({
      ...status,
      redirectUrl,
    });
    // Login can run on a shared host where the applicant cookie still names
    // another workspace. Persist the server-validated destination before navigation.
    if (!status.godAdmin && status.activeTenantId && status.tenantSubdomain) {
      response.cookies.set(ONBOARDING_TENANT_SLUG_COOKIE, status.tenantSubdomain, {
        path: "/", sameSite: "lax", secure: protocol === "https", maxAge: 60 * 60 * 24 * 365,
      });
    }
    return response;
  } catch (error) {
    console.error(
      "[recruiter-onboarding-status]",
      error instanceof Error ? error.message : error
    );
    return NextResponse.json({ error: "Could not resolve onboarding status" }, { status: 500 });
  }
}
