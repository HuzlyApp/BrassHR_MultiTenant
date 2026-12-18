import type { SidebarSection } from "@/app/admin_recruiter/components/sidebar-config";

export const CLIENT_PORTAL_VIEWS = [
  { key: "staff-requests", label: "Staff Requests", iconType: "Jobs" },
  { key: "schedule", label: "Schedule", iconType: "Schedule" },
  { key: "candidates", label: "Candidates", iconType: "Applicant" },
  { key: "timesheets", label: "Timesheets", iconType: "Time" },
  { key: "assignments", label: "Assignments", iconType: "Clients" },
  { key: "invoices", label: "Invoices", iconType: "Finance" },
  { key: "reports", label: "Reports", iconType: "Reports" },
  { key: "users-roles", label: "Users & Roles", iconType: "Teams" },
  { key: "audit-log", label: "Audit Log", iconType: "Legal Documents" },
] as const;
export type ClientPortalView = typeof CLIENT_PORTAL_VIEWS[number]["key"];
export function isClientPortalView(value: string): value is ClientPortalView {
  return CLIENT_PORTAL_VIEWS.some(view => view.key === value);
}
export const CLIENT_PORTAL_SIDEBAR_SECTIONS: SidebarSection[] = [
  { label: "Dashboard", href: "/admin_recruiter/clients", iconType: "Dashboard", matchPrefixes: ["/admin_recruiter/clients", "/admin_recruiter/facilities"] },
  ...CLIENT_PORTAL_VIEWS.map(view => ({
    label: view.label, iconType: view.iconType,
    href: `/admin_recruiter/clients/portal/${view.key}`,
    matchPrefixes: [`/admin_recruiter/clients/portal/${view.key}`],
  })),
];
