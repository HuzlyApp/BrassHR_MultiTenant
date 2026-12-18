import { expect, it } from "vitest";
import { CLIENT_PORTAL_SIDEBAR_SECTIONS } from "./client-portal-nav";
import { facilityManagerPathAllows } from "./manager-path-access";
import { sidebarLinkIsActive } from "@/lib/admin/sidebar-nav-state";

it("provides every requested menu with its own allowed, read-only destination and active state", () => {
  expect(CLIENT_PORTAL_SIDEBAR_SECTIONS.map(s => s.label)).toEqual(["Dashboard", "Staff Requests", "Schedule", "Candidates", "Timesheets", "Assignments", "Invoices", "Reports", "Users & Roles", "Audit Log"]);
  for (const section of CLIENT_PORTAL_SIDEBAR_SECTIONS) {
    expect(facilityManagerPathAllows(section.href, "GET", "client_portal")).toBe(true);
    expect(facilityManagerPathAllows(section.href, "POST", "client_portal")).toBe(false);
    const active = CLIENT_PORTAL_SIDEBAR_SECTIONS.filter(s => sidebarLinkIsActive({ ...s, matchExact: true }, section.href, null));
    expect(active.map(s => s.label)).toEqual([section.label]);
  }
  expect(facilityManagerPathAllows("/admin_recruiter/clients/portal/unknown", "GET", "client_portal")).toBe(false);
  expect(facilityManagerPathAllows("/admin_recruiter/settings/user-management", "GET", "client_portal")).toBe(false);
  expect(facilityManagerPathAllows("/admin_recruiter/clients/portal/timesheets", "GET", "facility_manager")).toBe(false);
});
