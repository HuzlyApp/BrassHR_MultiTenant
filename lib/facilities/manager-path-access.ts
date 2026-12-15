import { CLIENT_PORTAL_SIDEBAR_SECTIONS } from "./client-portal-nav";

/** Facility managers use a deliberately smaller API surface than internal staff. */
export function facilityManagerPathAllows(pathname: string, method: string, role = "facility_manager"): boolean {
  const path = pathname.split("?")[0].replace(/\/$/, "");
  if (/^\/api\/admin\/facility-portal\/people\/(applicant|worker)\/[0-9a-f-]{36}$/i.test(path)) return method.toUpperCase() === "GET";
  if (role === "client_portal") return method.toUpperCase() === "GET" && [
    ...CLIENT_PORTAL_SIDEBAR_SECTIONS.map(section => section.href),
    "/admin_recruiter/home", "/admin_recruiter/clients", "/admin_recruiter/facilities",
    "/api/admin/facility-portal", "/api/admin/access", "/api/auth/recruiter-onboarding-status",
  ].includes(path);
  if (path === "/api/admin/facility-portal") return ["GET", "POST", "DELETE"].includes(method.toUpperCase());
  return method.toUpperCase() === "GET" && [
    "/admin_recruiter/home", "/admin_recruiter/my-facilities", "/admin_recruiter/facilities", "/api/admin/access",
    "/api/auth/recruiter-onboarding-status",
  ].includes(path);
}
