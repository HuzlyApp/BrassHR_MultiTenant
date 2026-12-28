import { CLIENT_PORTAL_SIDEBAR_SECTIONS } from "./client-portal-nav";

const CLIENT_PORTAL_API_PATHS = [
  "/api/client-portal/schedule",
  "/api/client-portal/shifts",
  "/api/client-portal/approvals",
  "/api/client-portal/flags",
];

/** Facility managers use a deliberately smaller API surface than internal staff. */
export function facilityManagerPathAllows(pathname: string, method: string, role = "facility_manager"): boolean {
  const path = pathname.split("?")[0].replace(/\/$/, "");
  const upperMethod = method.toUpperCase();
  if (/^\/api\/admin\/facility-portal\/people\/(applicant|worker)\/[0-9a-f-]{36}$/i.test(path)) return upperMethod === "GET";
  if (role === "client_portal") {
    if (path === "/api/client-portal/schedule" || path === "/api/client-portal/approvals") {
      return upperMethod === "GET" || (path === "/api/client-portal/approvals" && upperMethod === "POST");
    }
    if (path === "/api/client-portal/shifts") {
      return upperMethod === "POST" || upperMethod === "PATCH";
    }
    if (path === "/api/client-portal/flags") {
      return upperMethod === "POST";
    }
    return upperMethod === "GET" && [
      ...CLIENT_PORTAL_SIDEBAR_SECTIONS.map(section => section.href),
      "/admin_recruiter/home", "/admin_recruiter/clients", "/admin_recruiter/facilities",
      "/api/admin/facility-portal", "/api/admin/access", "/api/auth/recruiter-onboarding-status",
      ...CLIENT_PORTAL_API_PATHS,
    ].includes(path);
  }
  if (path === "/api/admin/facility-portal") return ["GET", "POST", "DELETE"].includes(upperMethod);
  return upperMethod === "GET" && [
    "/admin_recruiter/home", "/admin_recruiter/my-facilities", "/admin_recruiter/facilities", "/api/admin/access",
    "/api/auth/recruiter-onboarding-status",
  ].includes(path);
}
