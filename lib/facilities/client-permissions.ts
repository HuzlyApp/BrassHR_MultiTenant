/** Capability baseline from BrassHR_Final_Prototype (3).html, PRESETS.full. */
export const CLIENT_PERMISSION_FEATURES = [
  [
    "dashboard",
    "Client dashboard",
    "View assigned facilities and the client dashboard",
    false,
  ],
  [
    "schedule",
    "Client schedule",
    "View published coverage for assigned facilities",
    false,
  ],
  [
    "download",
    "Client downloads",
    "Download authorized schedules, profiles and reports",
    false,
  ],
  [
    "shifts",
    "Client shifts",
    "Create, edit and cancel client shifts within the configured cutoff",
    true,
  ],
  [
    "assignments",
    "Assignment approvals",
    "Approve or decline proposed assignments",
    true,
  ],
  [
    "clock_ins",
    "Client clock-ins",
    "View clock activity in assigned facilities",
    false,
  ],
  [
    "timesheets",
    "Client timesheets",
    "View authorized worked time and weekly details",
    false,
  ],
  [
    "approvals",
    "Client timesheet approvals",
    "Approve or return submitted timesheets",
    true,
  ],
  [
    "attendance",
    "Attendance flags",
    "Flag attendance issues for the agency",
    true,
  ],
  [
    "people",
    "Client people",
    "View submitted candidates and assigned workers",
    false,
  ],
  [
    "worker_details",
    "Worker credentials",
    "View authorized worker profiles and credentials",
    false,
  ],
  [
    "ratings",
    "Worker ratings",
    "Rate workers and provide client feedback",
    true,
  ],
  [
    "requests",
    "Client staffing requests",
    "Create, edit and cancel staffing requests",
    true,
  ],
  [
    "standing",
    "Standing authorizations",
    "Manage repeat staffing authorizations",
    true,
  ],
  [
    "placements",
    "Placement approvals",
    "Approve or reject submitted placements",
    true,
  ],
  [
    "placement_managers",
    "Manager placement approval",
    "Permit the configured Manager placement workflow",
    true,
  ],
  [
    "interview_feedback",
    "Interview feedback",
    "Record advisory candidate interview feedback",
    true,
  ],
  [
    "overtime",
    "Overtime authorization",
    "Authorize overtime within configured limits",
    true,
  ],
  [
    "changes",
    "Extensions and changes",
    "Request or approve assignment changes",
    true,
  ],
  ["invoices", "Client invoices", "View client invoices", false],
  [
    "spend",
    "Client spend and bill rates",
    "View authorized billing, spend and budget information",
    false,
  ],
  [
    "reports",
    "Client reports",
    "View client workforce and hours reports",
    false,
  ],
  [
    "users",
    "Client contacts and access",
    "View client contacts and assigned access",
    false,
  ],
  ["audit", "Client audit log", "View client-scoped audit events", false],
] as const;
export function clientResourceForView(view: string): string | null {
  const key: Record<string, string> = {
    "staff-requests": "requests",
    schedule: "schedule",
    people: "people",
    candidates: "people",
    assignments: "people",
    "clock-ins": "clock_ins",
    timesheets: "timesheets",
    approvals: "approvals",
    invoices: "invoices",
    reports: "reports",
    "users-roles": "users",
    "audit-log": "audit",
  };
  return key[view] ? `client_${key[view]}` : null;
}
export function clientResourceForPath(
  pathname: string,
): { key: string; action?: "view" | "edit" | "delete" } | null {
  const path = pathname.split("?")[0].replace(/\/$/, "");
  const page = path.match(/^\/admin_recruiter\/clients\/portal\/([^/]+)$/);
  const time = path.match(
    /^\/api\/admin\/facility-portal\/time\/(clock-ins|timesheets|approvals)$/,
  );
  const view = page?.[1] ?? time?.[1];
  if (view) {
    const key = clientResourceForView(view);
    return key ? { key } : null;
  }
  if (
    /^\/api\/admin\/facility-portal\/time\/timesheets\/.+\/(approve|reject)$/.test(
      path,
    )
  )
    return { key: "client_approvals", action: "edit" };
  if (path.startsWith("/api/admin/facility-portal/staff-requests"))
    return {
      key: "client_requests",
      ...(path.endsWith("/cancel") ? { action: "delete" as const } : {}),
    };
  if (path.startsWith("/api/admin/facility-portal/people"))
    return { key: "client_people" };
  if (
    [
      "/admin_recruiter/clients",
      "/admin_recruiter/facilities",
      "/admin_recruiter/home",
    ].includes(path)
  )
    return { key: "client_dashboard" };
  return null;
}
