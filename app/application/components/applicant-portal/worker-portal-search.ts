import {
  CANDIDATE_SIDEBAR_SECTIONS,
  WORKER_SIDEBAR_SECTIONS,
} from "@/app/application/components/applicant-portal/worker-sidebar-config";

export type WorkerPortalSearchItem = {
  id: string;
  label: string;
  description: string;
  href: string;
  keywords: string[];
};

const EXTRA_SEARCH_ITEMS: WorkerPortalSearchItem[] = [
  {
    id: "tickets",
    label: "Support tickets",
    description: "View and track help requests",
    href: "/application/applicant-dashboard/tickets",
    keywords: ["ticket", "support", "help desk", "issue"],
  },
  {
    id: "overview",
    label: "Profile overview",
    description: "Account overview and completion",
    href: "/application/applicant-dashboard/profile",
    keywords: ["overview", "account", "profile home"],
  },
];

const SECTION_KEYWORDS: Record<string, string[]> = {
  Jobs: ["jobs", "openings", "apply", "career", "positions", "work type"],
  Schedule: ["calendar", "shifts", "appointments", "interview"],
  "Time Tracking": ["timesheet", "hours", "clock", "attendance", "clock-in"],
  Timesheets: ["timesheet", "hours", "pay period", "history"],
  Locations: ["facility", "site", "office", "map"],
  Chat: ["messages", "group chat", "messaging"],
  "Personal Information": ["profile", "contact", "address", "phone", "email", "name"],
  Applications: ["applied", "application", "status", "pipeline"],
  Documents: ["files", "resume", "upload", "pdf", "attachments"],
  Certifications: ["licenses", "license", "cpr", "credentials", "skills"],
  "Help & Support": ["help", "support", "faq", "assistant"],
  Taskboard: ["tasks", "task board", "to do", "assignments", "actions"],
  Payslips: ["payslip", "pay stub", "payroll", "salary", "net pay", "download"],
  Earnings: ["earnings", "pay", "gross", "net", "hours", "history", "compensation"],
  Profile: ["settings", "user settings", "preferred name", "photo", "bio"],
  Account: ["settings", "password", "2fa", "preferences", "deactivate", "login"],
};

function flattenSidebarSearchItems(candidate = false): WorkerPortalSearchItem[] {
  const items: WorkerPortalSearchItem[] = [];

  for (const section of candidate ? CANDIDATE_SIDEBAR_SECTIONS : WORKER_SIDEBAR_SECTIONS) {

    if (section.children?.length) {
      for (const child of section.children) {
        if (child.disabled || !child.href || child.href === "#") continue;
        items.push({
          id: `${section.label}:${child.label}`,
          label: child.label,
          description: section.label,
          href: child.href,
          keywords: [
            child.label.toLowerCase(),
            section.label.toLowerCase(),
            ...(SECTION_KEYWORDS[child.label] ?? []),
          ],
        });
      }
      continue;
    }

    if (section.disabled || !section.href || section.href === "#") continue;
    items.push({
      id: section.label,
      label: section.label,
      description: "Go to page",
      href: section.href,
      keywords: [section.label.toLowerCase(), ...(SECTION_KEYWORDS[section.label] ?? [])],
    });
  }

  return candidate ? items : [...items, ...EXTRA_SEARCH_ITEMS];
}

const CANDIDATE_CATALOG = flattenSidebarSearchItems(true);
const SEARCH_CATALOG = flattenSidebarSearchItems();

/** Default dropdown order when the search box is focused with an empty query. */
const FEATURED_SEARCH_IDS = [
  "Schedule:Calendar",
  "Time:Time Tracking",
  "Time:Timesheets",
  "Pay:Payslips",
  "Pay:Earnings",
  "Taskboard",
  "Help & Support",
] as const;

function featuredSearchPages(limit: number): WorkerPortalSearchItem[] {
  const byId = new Map(SEARCH_CATALOG.map((item) => [item.id, item]));
  const featured = FEATURED_SEARCH_IDS.map((id) => byId.get(id)).filter(
    (item): item is WorkerPortalSearchItem => Boolean(item)
  );
  if (featured.length >= limit) return featured.slice(0, limit);

  const used = new Set(featured.map((item) => item.id));
  for (const item of SEARCH_CATALOG) {
    if (used.has(item.id)) continue;
    featured.push(item);
    used.add(item.id);
    if (featured.length >= limit) break;
  }
  return featured;
}

export function getWorkerPortalSearchCatalog(): WorkerPortalSearchItem[] {
  return SEARCH_CATALOG;
}

export function searchWorkerPortal(
  query: string,
  limit = 10,
  candidate = false
): { pages: WorkerPortalSearchItem[]; jobsShortcut: WorkerPortalSearchItem | null } {
  const q = query.trim().toLowerCase();
  if (!q) {
    return { pages: candidate ? CANDIDATE_CATALOG.slice(0,limit) : featuredSearchPages(limit), jobsShortcut: null };
  }

  const scored = (candidate ? CANDIDATE_CATALOG : SEARCH_CATALOG).map((item) => {
    const haystack = `${item.label} ${item.description} ${item.keywords.join(" ")}`.toLowerCase();
    let score = 0;
    if (item.label.toLowerCase().startsWith(q)) score += 40;
    if (item.label.toLowerCase().includes(q)) score += 25;
    if (haystack.includes(q)) score += 10;
    for (const part of q.split(/\s+/).filter(Boolean)) {
      if (haystack.includes(part)) score += 5;
    }
    return { item, score };
  })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label));

  const pages = scored.slice(0, limit).map((entry) => entry.item);
  const jobsShortcut: WorkerPortalSearchItem = {
    id: `jobs-q:${q}`,
    label: `Search jobs for “${query.trim()}”`,
    description: "Open Jobs and filter openings",
    href: `/application/applicant-dashboard/jobs?q=${encodeURIComponent(query.trim())}`,
    keywords: [],
  };

  return { pages, jobsShortcut };
}
