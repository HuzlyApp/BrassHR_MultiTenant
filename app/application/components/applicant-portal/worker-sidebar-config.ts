import type { SidebarIconType } from "@/app/admin_recruiter/components/sidebar-icons";
import { isCandidatePortalPath as isCandidatePortalPathCanonical } from "@/lib/auth/portal-rbac";

export type WorkerSidebarLink = {
  label: string;
  href?: string;
  matchPrefixes: string[];
  matchExact?: boolean;
  disabled?: boolean;
  /** When set on schedule routes, only active for that view (?view=calendar vs attendance default). */
  scheduleView?: "calendar" | "attendance";
  /** When set, only active for that schedule page tab (?tab=timesheets). */
  scheduleTab?: "schedule" | "timesheets" | "notes" | "attendance" | "corrections";
  /** When set on profile routes, only active for that account tab (?tab=personal|applications). */
  accountTab?: "personal" | "applications";
};

export type WorkerSidebarSection = {
  label: string;
  href: string;
  iconType: SidebarIconType;
  matchPrefixes: string[];
  matchExact?: boolean;
  disabled?: boolean;
  action?: "messages";
  children?: WorkerSidebarLink[];
};

const ICON = {
  dashboard: "Dashboard",
  schedule: "Schedule",
  help: "Help & Support",
  logout: "Logout",
  time: "Time",
  // pay: "Pay", // Hidden for now — keep for future use.
  taskboard: "Taskboard",
} as const satisfies Record<string, SidebarIconType>;

const PORTAL_HOME = "/application/applicant-dashboard";
const WORKER_HOME = "/application/home";
const SCHEDULE_HOME = `${PORTAL_HOME}/schedule`;
const TIMESHEETS_HOME = `${SCHEDULE_HOME}/timesheets`;
// Pay routes — hidden for now; keep for future use.
// const PAY_HOME = `${PORTAL_HOME}/pay`;
// const PAYSLIPS_HOME = `${PAY_HOME}/payslips`;
// const EARNINGS_HOME = `${PAY_HOME}/earnings`;
const TASKBOARD_HOME = `${PORTAL_HOME}/taskboard`;
const SCHEDULE_ACTIVE_PREFIXES = [SCHEDULE_HOME, TIMESHEETS_HOME];
// const PAY_ACTIVE_PREFIXES = [PAY_HOME, PAYSLIPS_HOME, EARNINGS_HOME];

/** Figma worker Schedule menu — Calendar (month/list schedule). */
const SCHEDULE_CHILDREN: WorkerSidebarLink[] = [
  {
    label: "Calendar",
    href: `${SCHEDULE_HOME}?view=calendar`,
    matchPrefixes: [SCHEDULE_HOME],
    matchExact: true,
    scheduleView: "calendar",
    scheduleTab: "schedule",
  },
];

/** Figma worker Time menu — Time Tracking (clock) + Timesheets. */
const TIME_CHILDREN: WorkerSidebarLink[] = [
  {
    label: "Time Tracking",
    href: SCHEDULE_HOME,
    matchPrefixes: SCHEDULE_ACTIVE_PREFIXES,
    scheduleView: "attendance",
    scheduleTab: "schedule",
  },
  {
    label: "Timesheets",
    href: `${SCHEDULE_HOME}?tab=timesheets`,
    matchPrefixes: SCHEDULE_ACTIVE_PREFIXES,
    scheduleTab: "timesheets",
  },
  {label:"Corrections",href:SCHEDULE_HOME+"?tab=corrections",matchPrefixes:[SCHEDULE_HOME],scheduleTab:"corrections"},
  {label:"Attendance",href:SCHEDULE_HOME+"?tab=attendance",matchPrefixes:[SCHEDULE_HOME],scheduleTab:"attendance"},
];

/** Figma worker Pay menu — Payslips + Earnings. Hidden for now. */
// const PAY_CHILDREN: WorkerSidebarLink[] = [
//   {
//     label: "Payslips",
//     href: PAYSLIPS_HOME,
//     matchPrefixes: [PAYSLIPS_HOME],
//     matchExact: true,
//   },
//   {
//     label: "Earnings",
//     href: EARNINGS_HOME,
//     matchPrefixes: [EARNINGS_HOME],
//     matchExact: true,
//   },
// ];

/**
 * Worker portal sidebar — Figma "Dashboard - Main (Worker)" only:
 * Dashboard, Schedule, Time, Taskboard, Help & Support.
 * Pay is hidden for now.
 */
export const WORKER_SIDEBAR_SECTIONS: WorkerSidebarSection[] = [
  {
    label: "Dashboard",
    href: WORKER_HOME,
    iconType: ICON.dashboard,
    matchPrefixes: [WORKER_HOME, PORTAL_HOME],
    matchExact: true,
  },
  {
    label: "Schedule",
    href: `${SCHEDULE_HOME}?view=calendar`,
    iconType: ICON.schedule,
    // Shared /schedule path with Time — activate only via children (view/tab).
    matchPrefixes: [],
    children: SCHEDULE_CHILDREN,
  },
  {
    label: "Time",
    href: SCHEDULE_HOME,
    iconType: ICON.time,
    // Shared /schedule path with Schedule — activate only via children (view/tab).
    matchPrefixes: [],
    children: TIME_CHILDREN,
  },
  // {
  //   label: "Pay",
  //   href: PAYSLIPS_HOME,
  //   iconType: ICON.pay,
  //   matchPrefixes: PAY_ACTIVE_PREFIXES,
  //   children: PAY_CHILDREN,
  // }, // Hidden for now — keep for future use.
  {
    label: "Documents",
    href: PORTAL_HOME + "/documents",
    iconType:"Legal Documents",
    matchPrefixes:[PORTAL_HOME+"/documents", PORTAL_HOME+"/licenses"],
  },
  {
    label:"Messages",
    href:PORTAL_HOME+"/group-chat?tab=recruiter",
    iconType:"Chat",
    matchPrefixes:[PORTAL_HOME+"/group-chat"],
  },
  {
    label:"Notifications & Announcements",
    href:PORTAL_HOME+"/notifications",
    iconType:"Notifications",
    matchPrefixes:[PORTAL_HOME+"/notifications"],
  },
  {
    label: "Taskboard",
    href: TASKBOARD_HOME,
    iconType: ICON.taskboard,
    matchPrefixes: [TASKBOARD_HOME],
    matchExact: true,
  },
  {
    label: "Help & Support",
    href: `${PORTAL_HOME}/help`,
    iconType: ICON.help,
    matchPrefixes: [`${PORTAL_HOME}/help`, `${PORTAL_HOME}/tickets`],
  },
];

/**
 * Candidate portal sidebar — Figma "Candidate Portal":
 * Find Jobs, Applications, Resumes, Job Alerts, Notifications, Profile.
 */
export const CANDIDATE_SIDEBAR_SECTIONS: WorkerSidebarSection[] = [
  {
    label: "Messages",
    href: "/application/candidate/messages",
    iconType: "Mail",
    matchPrefixes: ["/application/candidate/messages"],
    matchExact: true,
  },
  {
    label: "Find Jobs",
    href: "/application/candidate/jobs",
    iconType: "Jobs",
    matchPrefixes: ["/application/candidate/jobs"],
    matchExact: true,
  },
  {
    label: "Applications & tasks",
    href: "/application/candidate/applications",
    iconType: "Applicant",
    matchPrefixes: ["/application/candidate/applications"],
    matchExact: true,
  },
  {
    label: "Resumes",
    href: "/application/candidate/resumes",
    iconType: "Legal Documents",
    matchPrefixes: ["/application/candidate/resumes"],
    matchExact: true,
  },
  {
    label: "Job Alerts",
    href: "/application/candidate/job-alerts",
    iconType: "Mail",
    matchPrefixes: ["/application/candidate/job-alerts"],
    matchExact: true,
  },
  {
    label: "Notifications",
    href: "/application/candidate/notifications",
    iconType: "Notifications",
    matchPrefixes: ["/application/candidate/notifications"],
    matchExact: true,
  },
  {
    label: "Profile",
    href: "/application/candidate/profile",
    iconType: "My Profile",
    matchPrefixes: ["/application/candidate/profile", "/application/candidate/account"],
  },
];

/**
 * Delegates to the canonical `/application/candidate` prefix check in `lib/auth/portal-rbac`
 * so the sidebar/header/logout agree with route-level role enforcement, instead of relying on
 * the sidebar's own link list (which can drift and miss candidate-only pages).
 */
export function isCandidatePortalPath(pathname: string | null | undefined): boolean {
  return isCandidatePortalPathCanonical(pathname ?? "");
}

export { ICON as WORKER_SIDEBAR_ICON_TYPES };

export const WORKER_SIDEBAR_EXPANDED_WIDTH = 272;
export const WORKER_SIDEBAR_COLLAPSED_WIDTH = 80;
/** Mobile mini rail below 500px — 20% narrower than {@link WORKER_SIDEBAR_COLLAPSED_WIDTH}. */
export const WORKER_SIDEBAR_COLLAPSED_WIDTH_NARROW = Math.round(WORKER_SIDEBAR_COLLAPSED_WIDTH * 0.8);
/** Extra-narrow mobile rail below 430px — 25% slimmer than narrow rail. */
export const WORKER_SIDEBAR_COLLAPSED_WIDTH_MOBILE = Math.round(WORKER_SIDEBAR_COLLAPSED_WIDTH_NARROW * 0.75);
