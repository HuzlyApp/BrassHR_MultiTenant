import type { SidebarIconType } from "@/app/admin_recruiter/components/sidebar-icons";
import { CANDIDATE_ROUTE_PREFIXES } from "@/app/admin_recruiter/components/candidates-tabs-config";
import { ADMIN_LAUNCH_PAD_ROUTE as LAUNCH_PAD_ROUTE } from "@/lib/signup/smb-post-signup";
import { editionTerms } from "@/lib/tenant/edition-terminology";

export type SidebarLink = {
  label: string;
  href: string;
  /** Permission resource. Omitted children inherit the parent section. */
  resourceKey?: string;
  matchPrefixes: string[];
  matchExact?: boolean;
  /** Paths that should not activate this link even if a matchPrefix matches. */
  matchExcludePrefixes?: string[];
  disabled?: boolean;
  /** Set while rendering so the current page can highlight this row. */
  active?: boolean;
  children?: SidebarLink[];
};

export type SidebarSection = {
  label: string;
  href: string;
  resourceKey?: string;
  iconType: SidebarIconType;
  matchPrefixes: string[];
  controlsActiveState?: boolean;
  disabled?: boolean;
  children?: SidebarLink[];
};

/** Default landing page after admin / recruiter login. */
export const ADMIN_RECRUITER_HOME_ROUTE = "/admin_recruiter/home";
/** SMB post-signup / Launch Pad goals screen (Figma). */
export const ADMIN_LAUNCH_PAD_ROUTE = LAUNCH_PAD_ROUTE;

const ICON = {
  launchPad: "Launch Pad",
  dashboard: "Dashboard",
  mail: "Mail",
  chat: "Chat",
  schedule: "Schedule",
  tickets: "Tickets",
  reports: "Reports",
  finance: "Finance",
  taskboard: "Taskboard",
  shifts: "Tickets",
  templateBuilder: "Template Builder",
  teams: "Teams",
  automation: "Automation",
  candidates: "Applicant",
  clients: "Clients",
  organization: "Organization",
  jobs: "Jobs",
  account: "My Profile",
  notifications: "Notifications",
  help: "Help & Support",
  settings: "Settings",
  time: "Time",
  pay: "Pay",
  logout: "Logout",
} as const satisfies Record<string, SidebarIconType>;

const DASHBOARD_OVERVIEW_BASE = "/admin_recruiter/dashboard/overview";

const DASHBOARD_BASE = "/admin_recruiter/dashboard";
const ONBOARDING_BUILDER_ROUTE = `${DASHBOARD_BASE}/onboarding-builder`;
const WORKFLOWS_ROUTE = `${DASHBOARD_BASE}/onboarding-flows`;
const TEMPLATES_ROUTE = `${DASHBOARD_BASE}/templates`;

const DASHBOARD_CHILDREN: SidebarLink[] = [
  {
    label: "Overview",
    href: DASHBOARD_OVERVIEW_BASE,
    matchPrefixes: [DASHBOARD_OVERVIEW_BASE],
    matchExact: true,
  },
  // {
  //   label: "Recruitment Analytics",
  //   href: `${DASHBOARD_OVERVIEW_BASE}/recruitment-analytics`,
  //   matchPrefixes: [`${DASHBOARD_OVERVIEW_BASE}/recruitment-analytics`],
  // }, // Hidden for now — keep for future use.
  // {
  //   label: "Workforce Analytics",
  //   href: `${DASHBOARD_OVERVIEW_BASE}/workforce-analytics`,
  //   matchPrefixes: [`${DASHBOARD_OVERVIEW_BASE}/workforce-analytics`],
  // }, // Hidden for now — keep for future use.
  // {
  //   label: "Financial Analytics",
  //   href: `${DASHBOARD_OVERVIEW_BASE}/financial-analytics`,
  //   matchPrefixes: [`${DASHBOARD_OVERVIEW_BASE}/financial-analytics`],
  // }, // Hidden for now — keep for future use.
  // {
  //   label: "Operational Insights",
  //   href: `${DASHBOARD_OVERVIEW_BASE}/operational-insights`,
  //   matchPrefixes: [`${DASHBOARD_OVERVIEW_BASE}/operational-insights`],
  // }, // Hidden for now — keep for future use.
];

const FINANCE_CHILDREN: SidebarLink[] = [
  { label: "Billing", href: "#", matchPrefixes: [], disabled: true },
  { label: "Invoices", href: "#", matchPrefixes: [], disabled: true },
];

const REPORTS_BASE = "/admin_recruiter/reports";

const REPORTS_CHILDREN: SidebarLink[] = [
  {
    label: "Overview",
    href: REPORTS_BASE,
    matchPrefixes: [REPORTS_BASE],
    matchExact: true,
  },
  // { label: "Recruitment Reports", href: "#", matchPrefixes: [], disabled: true }, // Hidden for now — keep for future use.
  // { label: "Workforce Reports", href: "#", matchPrefixes: [], disabled: true }, // Hidden for now — keep for future use.
  // { label: "Payroll Reports", href: "#", matchPrefixes: [], disabled: true }, // Hidden for now — keep for future use.
  // { label: "Financial Reports", href: "#", matchPrefixes: [], disabled: true }, // Hidden for now — keep for future use.
];

const SHIFTS_CHILDREN: SidebarLink[] = [
  { label: "All Shifts", href: "#", matchPrefixes: [], disabled: true },
  { label: "Open Shifts", href: "#", matchPrefixes: [], disabled: true },
  { label: "Upcoming Shifts", href: "#", matchPrefixes: [], disabled: true },
  { label: "In Progress", href: "#", matchPrefixes: [], disabled: true },
  { label: "Completed Shifts", href: "#", matchPrefixes: [], disabled: true },
  { label: "Unclaimed", href: "#", matchPrefixes: [], disabled: true },
];

export const WHO_IS_OFF_ROUTE = "/admin_recruiter/scheduling/who-is-off";
export const SHIFT_CALENDAR_ROUTE = "/admin_recruiter/calendar/shifts";
export const CLOCK_INS_ROUTE = "/admin_recruiter/attendance";
export const TIMESHEETS_ROUTE = "/admin_recruiter/timesheets";

const SCHEDULING_CHILDREN: SidebarLink[] = [
  {
    label: "Week View",
    href: SHIFT_CALENDAR_ROUTE,
    matchPrefixes: [SHIFT_CALENDAR_ROUTE, "/admin_recruiter/scheduling"],
    // `/admin_recruiter/scheduling` also prefixes who-is-off / requests — keep only Week View routes active.
    matchExcludePrefixes: [WHO_IS_OFF_ROUTE, "/admin_recruiter/scheduling/requests"],
  },
  {
    label: "Who is off",
    href: WHO_IS_OFF_ROUTE,
    matchPrefixes: [WHO_IS_OFF_ROUTE],
  },
];

const TIME_CHILDREN: SidebarLink[] = [
  {
    label: "Clock-ins",
    href: CLOCK_INS_ROUTE,
    matchPrefixes: [CLOCK_INS_ROUTE],
  },
  {
    label: "Timesheets",
    href: TIMESHEETS_ROUTE,
    matchPrefixes: [TIMESHEETS_ROUTE],
  },
  { label: "Approvals", href: "#", matchPrefixes: [], disabled: true },
];

// Time and Pay are hidden until those screens are built.
// const TIME_CHILDREN: SidebarLink[] = [
//   { label: "Clock-ins", href: "#", matchPrefixes: [], disabled: true },
//   { label: "Timesheets", href: "#", matchPrefixes: [], disabled: true },
//   { label: "Approvals", href: "#", matchPrefixes: [], disabled: true },
// ];
//
// const PAY_CHILDREN: SidebarLink[] = [
//   { label: "Payroll Export", href: "#", matchPrefixes: [], disabled: true },
//   { label: "Bill / Pay Rates", href: "#", matchPrefixes: [], disabled: true },
// ];

// Taskboard is hidden for now. Interviews lives under Candidates.
// const TASKBOARD_CHILDREN: SidebarLink[] = [
//   // {
//   //   label: "Onboarding",
//   //   href: "#",
//   //   matchPrefixes: [],
//   //   disabled: true,
//   // }, // Hidden for now — keep for future use.
//   {
//     label: "Interviews",
//     href: "/admin_recruiter/calendar",
//     matchPrefixes: ["/admin_recruiter/calendar"],
//     matchExact: true,
//   },
//   // {
//   //   label: "Calls",
//   //   href: "#",
//   //   matchPrefixes: [],
//   //   disabled: true,
//   // }, // Hidden for now — keep for future use.
// ];
//
// const TASKBOARD_ACTIVE_PREFIXES: string[] = [];

const EMAIL_TEMPLATES_ROUTE = "/admin_recruiter/email-templates";
const TEMPLATE_BUILDER_ROUTE = "/admin_recruiter/template-builder";

const TEMPLATES_CHILDREN: SidebarLink[] = [
  {
    label: "Document Templates",
    href: TEMPLATE_BUILDER_ROUTE,
    matchPrefixes: [TEMPLATE_BUILDER_ROUTE],
  },
  {
    label: "Email Templates",
    href: EMAIL_TEMPLATES_ROUTE,
    matchPrefixes: [EMAIL_TEMPLATES_ROUTE],
  },
  {
    label: "Onboarding Templates",
    href: "/admin_recruiter/dashboard/templates",
    matchPrefixes: ["/admin_recruiter/dashboard/templates"],
  },
];

const TEMPLATES_ACTIVE_PREFIXES = [
  EMAIL_TEMPLATES_ROUTE,
  TEMPLATE_BUILDER_ROUTE,
  "/admin_recruiter/settings/templates",
  "/admin_recruiter/dashboard/templates",
];

const JOBS_ROUTE = "/admin_recruiter/jobs";
export const APPLICATIONS_ROUTE = "/admin_recruiter/applications";


const RECRUITMENT_CHILDREN: SidebarLink[] = [
  // {
  //   label: "Candidates",
  //   href: "/admin_recruiter/candidates",
  //   matchPrefixes: CANDIDATE_ROUTE_PREFIXES,
  // },
  {
    label: "Applicants",
    href: APPLICATIONS_ROUTE,
    matchPrefixes: [APPLICATIONS_ROUTE],
  },
  {
    label: "Interviews",
    href: "/admin_recruiter/calendar",
    matchPrefixes: ["/admin_recruiter/calendar"],
    matchExact: true,
  },
  {
    label: "Jobs",
    href: JOBS_ROUTE,
    resourceKey: "jobs",
    matchPrefixes: [JOBS_ROUTE],
  },
];

const WORKERS_ROUTE = "/admin_recruiter/workers";

const WORKFORCE_CHILDREN: SidebarLink[] = [
  {
    label: "Workers",
    href: WORKERS_ROUTE,
    matchPrefixes: [WORKERS_ROUTE],
  },
  {
    label: "Managers",
    href: "/admin_recruiter/managers",
    matchPrefixes: ["/admin_recruiter/managers"],
  },
];

const WORKFLOW_MAPPINGS_ROUTE = `${DASHBOARD_BASE}/workflow-mappings`;

const LEGAL_DOCUMENTS_ROUTE = "/admin_recruiter/legal-documents";

const AUTOMATION_CHILDREN: SidebarLink[] = [
  {
    label: "Workflows",
    href: WORKFLOWS_ROUTE,
    matchPrefixes: [WORKFLOWS_ROUTE, TEMPLATES_ROUTE, WORKFLOW_MAPPINGS_ROUTE, ONBOARDING_BUILDER_ROUTE],
  },
  {
    label: "Library",
    href: `${DASHBOARD_BASE}/workflowlibrary`,
    matchPrefixes: [`${DASHBOARD_BASE}/workflowlibrary`],
  },
  {
    label: "Legal Documents",
    href: LEGAL_DOCUMENTS_ROUTE,
    resourceKey: "settings_company",
    matchPrefixes: [LEGAL_DOCUMENTS_ROUTE],
  },
];

const AUTOMATION_ACTIVE_PREFIXES = [
  ONBOARDING_BUILDER_ROUTE,
  WORKFLOWS_ROUTE,
  TEMPLATES_ROUTE,
  WORKFLOW_MAPPINGS_ROUTE,
  `${DASHBOARD_BASE}/workflowlibrary`,
  LEGAL_DOCUMENTS_ROUTE,
];

export const CLIENTS_ROUTE = "/admin_recruiter/clients";
export const CLIENT_REQUESTS_ROUTE = "/admin_recruiter/clients/requests";
export const FACILITIES_ROUTE = "/admin_recruiter/facilities";
export const ASSIGNMENTS_ROUTE = "/admin_recruiter/assignments";

export const CLIENT_CHILDREN: SidebarLink[] = [
  {
    label: "Clients",
    href: CLIENTS_ROUTE,
    matchPrefixes: [CLIENTS_ROUTE],
    matchExcludePrefixes: [CLIENT_REQUESTS_ROUTE],
  },
  {
    label: "Client requests",
    href: CLIENT_REQUESTS_ROUTE,
    matchPrefixes: [CLIENT_REQUESTS_ROUTE],
  },
  {
    label: "Locations",
    href: FACILITIES_ROUTE,
    matchPrefixes: [FACILITIES_ROUTE],
  },
  {
    label: "Assignments",
    href: ASSIGNMENTS_ROUTE,
    matchPrefixes: [ASSIGNMENTS_ROUTE],
  },
];

const ORGANIZATION_CHILDREN: SidebarLink[] = CLIENT_CHILDREN;

// Jobs moved under Hiring

const DASHBOARD_ACTIVE_PREFIXES = [DASHBOARD_OVERVIEW_BASE];

const MAIL_ROUTE = "/admin_recruiter/mail";

/** Figma order: Dashboard → Reports → Shifts → Scheduling */
const FIGMA_PRIMARY_SECTIONS: SidebarSection[] = [
  {
    label: "Dashboard",
    href: "#",
    resourceKey: "dashboard",
    iconType: ICON.dashboard,
    matchPrefixes: DASHBOARD_ACTIVE_PREFIXES,
    children: DASHBOARD_CHILDREN,
  },
  // {
  //   label: "Reports",
  //   href: "#",
  //   iconType: ICON.reports,
  //   matchPrefixes: ["/admin_recruiter/reports"],
  //   children: REPORTS_CHILDREN,
  // }, // Moved under Settings.
  {
    label: "Shifts",
    href: "#",
    iconType: ICON.shifts,
    matchPrefixes: [],
    children: SHIFTS_CHILDREN,
  },
  {
    label: "Schedule",
    href: "#",
    resourceKey: "scheduling",
    iconType: ICON.schedule,
    matchPrefixes: [SHIFT_CALENDAR_ROUTE, WHO_IS_OFF_ROUTE, "/admin_recruiter/scheduling"],
    children: SCHEDULING_CHILDREN,
  },
];

const EXTRA_TOP_SECTIONS: SidebarSection[] = [
  {
    label: "Mail",
    href: MAIL_ROUTE,
    resourceKey: "mail",
    iconType: ICON.mail,
    matchPrefixes: [MAIL_ROUTE],
  },
  {
    label: "Templates",
    href: "#",
    iconType: ICON.templateBuilder,
    matchPrefixes: TEMPLATES_ACTIVE_PREFIXES,
    children: TEMPLATES_CHILDREN,
  },
  // {
  //   label: "Taskboard",
  //   href: "#",
  //   iconType: ICON.taskboard,
  //   matchPrefixes: TASKBOARD_ACTIVE_PREFIXES,
  //   children: TASKBOARD_CHILDREN,
  // }, // Hidden for now — Interviews moved under Candidates.
  {
    label: "Chat",
    href: "/admin_recruiter/messages",
    resourceKey: "chat",
    iconType: ICON.chat,
    matchPrefixes: ["/admin_recruiter/messages"],
  },
  {
    label: "Finance",
    href: "#",
    iconType: ICON.finance,
    matchPrefixes: [],
    disabled: true,
    children: FINANCE_CHILDREN,
  },
];

const SETTINGS_ROUTE = "/admin_recruiter/settings";
const SETTINGS_BRANDING_ROUTE = `${SETTINGS_ROUTE}/branding`;
const SETTINGS_COMPANY_PROFILE_ROUTE = `${SETTINGS_ROUTE}/company-profile`;
const HELP_SUPPORT_ROUTE = "/admin_recruiter/help-support";

/** App Settings rail children. Personal Settings live in the header user dropdown. */
const SETTINGS_CHILDREN: SidebarLink[] = [
  {
    label: "Company",
    href: "#",
    resourceKey: "settings_company",
    matchPrefixes: [
      SETTINGS_COMPANY_PROFILE_ROUTE,
      SETTINGS_BRANDING_ROUTE,
      `${SETTINGS_ROUTE}/user-management`,
      `${SETTINGS_ROUTE}/admin-console`,
      `${SETTINGS_ROUTE}/roles`,
      `${SETTINGS_ROUTE}/departments`,
      `${SETTINGS_ROUTE}/integrations`,
      `${SETTINGS_ROUTE}/hiring-theme`,
      "/admin_recruiter/account/business-info",
    ],
    children: [
      {
        label: "Company Profile",
        href: SETTINGS_COMPANY_PROFILE_ROUTE,
        matchPrefixes: [SETTINGS_COMPANY_PROFILE_ROUTE, "/admin_recruiter/account/business-info"],
      },
      {
        label: "User Management",
        href: `${SETTINGS_ROUTE}/user-management`,
        matchPrefixes: [
          `${SETTINGS_ROUTE}/user-management`,
          `${SETTINGS_ROUTE}/admin-console`,
          `${SETTINGS_ROUTE}/roles`,
        ],
      },
      {
        label: "Departments",
        href: `${SETTINGS_ROUTE}/departments`,
        matchPrefixes: [`${SETTINGS_ROUTE}/departments`],
      },
      {
        label: "Branding",
        href: SETTINGS_BRANDING_ROUTE,
        matchPrefixes: [SETTINGS_BRANDING_ROUTE, `${SETTINGS_ROUTE}/hiring-theme`],
      },
      {
        label: "Integrations",
        href: `${SETTINGS_ROUTE}/integrations`,
        matchPrefixes: [`${SETTINGS_ROUTE}/integrations`],
      },
    ],
  },
  {
    label: "Hiring Setup",
    href: "#",
    resourceKey: "settings_company",
    matchPrefixes: [
      `${SETTINGS_ROUTE}/profession`,
      `${SETTINGS_ROUTE}/assessment`,
      `${SETTINGS_ROUTE}/statuses`,
      ...TEMPLATES_ACTIVE_PREFIXES,
    ],
    children: [
      {
        label: "Professions",
        href: `${SETTINGS_ROUTE}/profession`,
        matchPrefixes: [`${SETTINGS_ROUTE}/profession`],
      },
      {
        label: "Status Catalog",
        href: `${SETTINGS_ROUTE}/statuses`,
        matchPrefixes: [`${SETTINGS_ROUTE}/statuses`],
      },
      {
        label: "Assessment",
        href: `${SETTINGS_ROUTE}/assessment`,
        matchPrefixes: [`${SETTINGS_ROUTE}/assessment`],
      },
      {
        label: "Templates",
        href: "#",
        matchPrefixes: TEMPLATES_ACTIVE_PREFIXES,
        children: TEMPLATES_CHILDREN,
      },
    ],
  },
  {
    label: "Billing & Subscription",
    href: `${SETTINGS_ROUTE}/billing`,
    resourceKey: "settings_company",
    matchPrefixes: [`${SETTINGS_ROUTE}/billing`],
  },
];

const SETTINGS_MATCH_PREFIXES = [
  SETTINGS_ROUTE,
  "/admin_recruiter/account/business-info",
];

const HELP_SUPPORT_SECTION: SidebarSection = {
  label: "Help & Support",
  href: HELP_SUPPORT_ROUTE,
  resourceKey: "settings_help",
  iconType: ICON.help,
  matchPrefixes: [HELP_SUPPORT_ROUTE],
};

/** Company admin: Automation lives under Settings (Templates already under Hiring Setup). */
const ADMIN_SETTINGS_CHILDREN: SidebarLink[] = [
  ...SETTINGS_CHILDREN,
  {
    label: "Workflows",
    href: "#",
    resourceKey: "settings_automation",
    matchPrefixes: AUTOMATION_ACTIVE_PREFIXES,
    children: AUTOMATION_CHILDREN,
  },
];

function settingsSection(children: SidebarLink[], matchPrefixes: string[]): SidebarSection {
  return {
    label: "Settings",
    href: "#",
    iconType: ICON.settings,
    matchPrefixes,
    children,
  };
}

const SHARED_FOOTER_SECTIONS: SidebarSection[] = [
  settingsSection(SETTINGS_CHILDREN, SETTINGS_MATCH_PREFIXES),
  HELP_SUPPORT_SECTION,
];

const ADMIN_SETTINGS_SECTION = settingsSection(ADMIN_SETTINGS_CHILDREN, SETTINGS_MATCH_PREFIXES);

/** Company owner / admin recruiter (client login). */
export const CLIENT_SIDEBAR_SECTIONS: SidebarSection[] = [
  {
    label: "Launch Pad",
    href: ADMIN_LAUNCH_PAD_ROUTE,
    // Shown only for tenant admin / god admin in AdminRecruiterSidebar (not module grants).
    resourceKey: "settings_company",
    iconType: ICON.launchPad,
    matchPrefixes: [ADMIN_LAUNCH_PAD_ROUTE],
  },
  {
    label: "Dashboard",
    href: ADMIN_RECRUITER_HOME_ROUTE,
    resourceKey: "dashboard",
    iconType: ICON.dashboard,
    matchPrefixes: [ADMIN_RECRUITER_HOME_ROUTE, DASHBOARD_OVERVIEW_BASE, "/admin_recruiter/dashboard/home"],
  },
  {
    label: "Hiring",
    href: "#",
    iconType: ICON.candidates,
    matchPrefixes: [APPLICATIONS_ROUTE, ...CANDIDATE_ROUTE_PREFIXES, JOBS_ROUTE],
    children: RECRUITMENT_CHILDREN.map((child) => ({
      ...child,
      resourceKey: child.resourceKey ?? "hiring",
    })),
  },
  {
    label: "People",
    href: "#",
    resourceKey: "people",
    iconType: ICON.teams,
    matchPrefixes: ["/admin_recruiter/workers", "/admin_recruiter/managers"],
    children: WORKFORCE_CHILDREN,
  },
  {
    label: "Clients",
    href: "#",
    resourceKey: "organization",
    iconType: ICON.clients,
    matchPrefixes: [CLIENTS_ROUTE, CLIENT_REQUESTS_ROUTE, FACILITIES_ROUTE, ASSIGNMENTS_ROUTE],
    children: CLIENT_CHILDREN,
  },
  {
    label: "Schedule",
    href: "#",
    resourceKey: "scheduling",
    iconType: ICON.schedule,
    matchPrefixes: [SHIFT_CALENDAR_ROUTE, WHO_IS_OFF_ROUTE, "/admin_recruiter/scheduling"],
    children: SCHEDULING_CHILDREN,
  },
  {
    label: "Time",
    href: "#",
    resourceKey: "scheduling",
    iconType: ICON.time,
    matchPrefixes: [CLOCK_INS_ROUTE, TIMESHEETS_ROUTE],
    children: TIME_CHILDREN,
  },
  // {
  //   label: "Pay",
  //   href: "#",
  //   iconType: ICON.pay,
  //   matchPrefixes: [],
  //   children: [
  //     { label: "Payroll Export", href: "#", matchPrefixes: [], disabled: true },
  //     { label: "Bill / Pay Rates", href: "#", matchPrefixes: [], disabled: true },
  //   ],
  // }, // Hidden for now — keep for future use.
  {
    label: "Reports",
    href: "#",
    resourceKey: "settings_reports",
    iconType: ICON.reports,
    matchPrefixes: [REPORTS_BASE],
    children: REPORTS_CHILDREN,
  },
  {
    label: "Mail",
    href: MAIL_ROUTE,
    resourceKey: "mail",
    iconType: ICON.mail,
    matchPrefixes: [MAIL_ROUTE],
  },
  {
    label: "Chat",
    href: "/admin_recruiter/messages",
    resourceKey: "chat",
    iconType: ICON.chat,
    matchPrefixes: ["/admin_recruiter/messages"],
  },
  // Help & Support sits below Settings.
  ADMIN_SETTINGS_SECTION,
  HELP_SUPPORT_SECTION,
];

/** Staffing-only sidebar rows (hidden for SMB edition). Chat stays visible. */
const STAFFING_ONLY_SIDEBAR_LABELS = new Set(["Clients", "Mail"]);

const SMB_WORK_SITES_SECTION: SidebarSection = {
  label: "Work Sites",
  href: "#",
  resourceKey: "organization",
  iconType: ICON.organization,
  matchPrefixes: [FACILITIES_ROUTE, "/admin_recruiter/my-facilities", ASSIGNMENTS_ROUTE],
  children: [
    {
      label: "Locations",
      href: FACILITIES_ROUTE,
      matchPrefixes: [FACILITIES_ROUTE, "/admin_recruiter/my-facilities"],
    },
    {
      label: "Assignments",
      href: ASSIGNMENTS_ROUTE,
      matchPrefixes: [ASSIGNMENTS_ROUTE],
    },
  ],
};

/**
 * SMB owner rail: Launch Pad, Dashboard, Hiring, People, Work Sites, Schedule,
 * Time, Reports, Chat, Settings, Help — without Clients / Mail.
 */
export const SMB_CLIENT_SIDEBAR_SECTIONS: SidebarSection[] = CLIENT_SIDEBAR_SECTIONS.flatMap(
  (section) => {
    if (section.label === "Clients") return [SMB_WORK_SITES_SECTION];
    if (STAFFING_ONLY_SIDEBAR_LABELS.has(section.label)) return [];
    return [withSmbTerminology(section)];
  }
);

/** People → Workers uses the SMB terminology map (now "Workers", same as Staffing). Copies the section; Staffing is untouched. */
function withSmbTerminology(section: SidebarSection): SidebarSection {
  if (!section.children?.some((child) => child.href === WORKERS_ROUTE)) return section;
  const terms = editionTerms("smb");
  return {
    ...section,
    children: section.children.map((child) =>
      child.href === WORKERS_ROUTE ? { ...child, label: terms.workers } : child
    ),
  };
}

/** Pick the tenant owner sidebar for the classified product edition. */
export function clientSidebarSectionsForEdition(
  edition: "smb" | "staffing" | null | undefined
): SidebarSection[] {
  return edition === "smb" ? SMB_CLIENT_SIDEBAR_SECTIONS : CLIENT_SIDEBAR_SECTIONS;
}

/** Brass HR platform god admin viewing admin recruiter. */
export const GOD_ADMIN_SIDEBAR_SECTIONS: SidebarSection[] = [
  ...FIGMA_PRIMARY_SECTIONS,
  {
    label: "Hiring",
    href: "#",
    resourceKey: "hiring",
    iconType: ICON.candidates,
    matchPrefixes: [APPLICATIONS_ROUTE, ...CANDIDATE_ROUTE_PREFIXES, JOBS_ROUTE],
    children: RECRUITMENT_CHILDREN,
  },
  {
    label: "People",
    href: "#",
    resourceKey: "people",
    iconType: ICON.teams,
    matchPrefixes: ["/admin_recruiter/workers", "/admin_recruiter/managers"],
    children: WORKFORCE_CHILDREN,
  },
  {
    label: "Clients",
    href: "#",
    iconType: ICON.clients,
    matchPrefixes: ["/godadmin/tenants", "/godadmin", CLIENTS_ROUTE, CLIENT_REQUESTS_ROUTE, FACILITIES_ROUTE, ASSIGNMENTS_ROUTE],
    children: [
      { label: "All Clients", href: "/godadmin/tenants", matchPrefixes: ["/godadmin/tenants", "/godadmin"] },
      { label: "Clients", href: CLIENTS_ROUTE, matchPrefixes: [CLIENTS_ROUTE], matchExcludePrefixes: [CLIENT_REQUESTS_ROUTE] },
      { label: "Client requests", href: CLIENT_REQUESTS_ROUTE, matchPrefixes: [CLIENT_REQUESTS_ROUTE] },
      { label: "Locations", href: FACILITIES_ROUTE, matchPrefixes: [FACILITIES_ROUTE] },
      { label: "Assignments", href: ASSIGNMENTS_ROUTE, matchPrefixes: [ASSIGNMENTS_ROUTE] },
    ],
  },
  {
    label: "Organization",
    href: "#",
    resourceKey: "organization",
    iconType: ICON.organization,
    matchPrefixes: ["/admin_recruiter/facilities"],
    children: ORGANIZATION_CHILDREN,
  },
  {
    label: "Automation",
    href: "#",
    iconType: ICON.automation,
    matchPrefixes: AUTOMATION_ACTIVE_PREFIXES,
    children: AUTOMATION_CHILDREN,
  },
  ...EXTRA_TOP_SECTIONS,
  // {
  //   label: "Profile",
  //   href: "/admin_recruiter/account/personal",
  //   iconType: ICON.account,
  //   matchPrefixes: ["/admin_recruiter/account"],
  // }, // Moved under Settings.
  // {
  //   label: "Notifications",
  //   href: "/admin_recruiter/notifications",
  //   iconType: ICON.notifications,
  //   matchPrefixes: ["/admin_recruiter/notifications"],
  // }, // Moved under Settings.
  ...SHARED_FOOTER_SECTIONS,
];

export { ICON as SIDEBAR_ICON_TYPES };
