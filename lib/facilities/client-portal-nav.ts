import { clientResourceForView } from "./client-permissions";
import type { SidebarSection } from "@/app/admin_recruiter/components/sidebar-config";

export const CLIENT_PORTAL_VIEWS = [
  { key: "staff-requests", label: "Staff Requests", iconType: "Jobs" },
  { key: "schedule", label: "Schedule", iconType: "Schedule" },
  { key: "people", label: "People", iconType: "Applicant" },
  { key: "candidates", label: "Candidates", iconType: "Applicant" },
  { key: "timesheets", label: "Timesheets", iconType: "Time" },
  { key: "clock-ins", label: "Clock-ins", iconType: "Time" },
  { key: "approvals", label: "Approvals", iconType: "Time" },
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
  { label: "Dashboard", resourceKey: "client_dashboard", href: "/admin_recruiter/clients", iconType: "Dashboard", matchPrefixes: ["/admin_recruiter/clients", "/admin_recruiter/facilities"] },
  ...CLIENT_PORTAL_VIEWS.filter(view => !["candidates", "assignments", "clock-ins", "timesheets", "approvals"].includes(view.key)).map(view => ({
    label: view.label, resourceKey: clientResourceForView(view.key) ?? undefined, iconType: view.iconType,
    href: `/admin_recruiter/clients/portal/${view.key}`,
    matchPrefixes: [`/admin_recruiter/clients/portal/${view.key}`],
  })),
  {
    label: "Time", href: "/admin_recruiter/clients/portal/clock-ins", iconType: "Time",
    matchPrefixes: ["clock-ins", "timesheets", "approvals"].map(view => `/admin_recruiter/clients/portal/${view}`),
    children: ["clock-ins", "timesheets", "approvals"].map(view => ({
      resourceKey: clientResourceForView(view) ?? undefined,
      label: view === "clock-ins" ? "Clock-ins" : view === "timesheets" ? "Timesheets" : "Approvals",
      href: `/admin_recruiter/clients/portal/${view}`, matchPrefixes: [`/admin_recruiter/clients/portal/${view}`],
    })),
  },
];
export const CLIENT_TIME_SIDEBAR_SECTION = CLIENT_PORTAL_SIDEBAR_SECTIONS[CLIENT_PORTAL_SIDEBAR_SECTIONS.length - 1];
