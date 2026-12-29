import { CLIENT_PORTAL_SIDEBAR_SECTIONS } from "./client-portal-nav";

const CLIENT_PORTAL_API_PATHS = [
  "/api/client-portal/schedule",
  "/api/client-portal/shifts",
  "/api/client-portal/approvals",
  "/api/client-portal/flags",
];

/** Facility managers use a deliberately smaller API surface than internal staff. */
export function facilityManagerPathAllows(pathname: string, method: string, role = "facility_manager"): boolean {
  if (["client_portal","client_admin"].includes(role) && ["/api/client-portal/schedule","/api/client-portal/approvals","/api/client-portal/shifts","/api/client-portal/flags"].includes(pathname.split("?")[0])) {
    const path=pathname.split("?")[0], verb=method.toUpperCase();
    if(verb==="GET") return path.endsWith("/schedule") || path.endsWith("/approvals");
    return role==="client_admin" && (verb==="POST" && !path.endsWith("/schedule") || verb==="PATCH" && path.endsWith("/shifts"));
  }
  const path = pathname.split("?")[0].replace(/\/$/, "");
  if (/^\/api\/admin\/facility-portal\/time\/(clock-ins|timesheets|approvals)$/.test(path)) return method.toUpperCase() === "GET";
  if (/^\/api\/admin\/facility-portal\/time\/timesheets\/[0-9a-f-]{36}\/(approve|reject)$/i.test(path)) return role !== "client_portal" && method.toUpperCase() === "POST";
  if (["clock-ins", "timesheets", "approvals"].some(view => path === `/admin_recruiter/clients/portal/${view}`)) return method.toUpperCase() === "GET";
  if (/^\/api\/admin\/facility-portal\/people\/(applicant|worker)\/[0-9a-f-]{36}$/i.test(path)) return method.toUpperCase() === "GET";
  if (role === "client_portal" && (path === "/api/admin/facility-portal/people" || path.startsWith("/api/admin/facility-portal/staff-requests"))) return method.toUpperCase() === "GET";
  if (role === "client_admin") {
    const verb = method.toUpperCase();
    if (path === "/api/admin/facility-portal/staff-requests") return ["GET", "POST"].includes(verb);
    if (/^\/api\/admin\/facility-portal\/staff-requests\/[0-9a-f-]{36}$/i.test(path)) return ["GET", "PATCH"].includes(verb);
    if (/^\/api\/admin\/facility-portal\/staff-requests\/[0-9a-f-]{36}\/cancel$/i.test(path)) return verb === "POST";
    if (path === "/api/admin/facility-portal/people") return verb === "GET";
  }
  if (["client_portal", "client_admin"].includes(role)) return method.toUpperCase() === "GET" && [
    ...CLIENT_PORTAL_SIDEBAR_SECTIONS.map(section => section.href),
    "/admin_recruiter/clients/portal/candidates", "/admin_recruiter/clients/portal/assignments",
    "/admin_recruiter/home", "/admin_recruiter/clients", "/admin_recruiter/facilities",
    "/api/admin/facility-portal", "/api/admin/access", "/api/auth/recruiter-onboarding-status",
  ].includes(path);
  if (path === "/api/admin/facility-portal") return ["GET", "POST", "DELETE"].includes(method.toUpperCase());
  return method.toUpperCase() === "GET" && [
    "/admin_recruiter/home", "/admin_recruiter/my-facilities", "/admin_recruiter/facilities", "/api/admin/access",
    "/api/auth/recruiter-onboarding-status",
  ].includes(path);
}
