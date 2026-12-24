import {
  APPLICATIONS_ROUTE,
  clientSidebarSectionsForEdition,
  type SidebarLink,
  type SidebarSection,
} from "@/app/admin_recruiter/components/sidebar-config";
import type { Edition } from "@/lib/tenant/edition-features";

export type AdminHeaderSearchItem = {
  id: string;
  label: string;
  description: string;
  href: string;
  kind: "page" | "person" | "job" | "location" | "shortcut";
};

const SECTION_KEYWORDS: Record<string, string[]> = {
  "Launch Pad": ["launch", "onboarding", "setup", "goals"],
  Dashboard: ["home", "overview", "metrics"],
  Hiring: ["recruiting", "pipeline", "applicants"],
  Candidates: ["applicants", "talent", "people search"],
  Applicants: ["candidates", "applications", "pipeline"],
  Jobs: ["requisitions", "postings", "openings", "roles"],
  People: ["workforce", "employees", "staff"],
  Workers: ["employees", "active workers", "workforce"],
  Clients: ["organizations", "accounts", "customers"],
  "Client requests": ["staff requests", "sourcing", "client staffing requests"],
  Facilities: ["locations", "sites", "buildings"],
  Locations: ["facilities", "sites", "buildings"],
  Schedule: ["calendar", "shifts", "who is off"],
  Time: ["attendance", "timesheets", "clock"],
  Reports: ["analytics", "productivity"],
  Mail: ["email", "inbox"],
  Chat: ["messages", "messaging"],
  Settings: ["configuration", "admin", "company"],
  "Help & Support": ["faq", "help desk", "support"],
};

function pushLink(
  items: AdminHeaderSearchItem[],
  link: SidebarLink,
  parentLabel: string,
  seen: Set<string>
) {
  if (link.disabled) return;
  if (link.children?.length) {
    for (const child of link.children) {
      pushLink(items, child, link.label, seen);
    }
    return;
  }
  const href = link.href?.trim() ?? "";
  if (!href || href === "#") return;
  const id = `page:${href}`;
  if (seen.has(id)) return;
  seen.add(id);
  items.push({
    id,
    label: link.label,
    description: parentLabel,
    href,
    kind: "page",
  });
}

function flattenSections(sections: SidebarSection[]): AdminHeaderSearchItem[] {
  const items: AdminHeaderSearchItem[] = [];
  const seen = new Set<string>();
  for (const section of sections) {
    if (section.children?.length) {
      for (const child of section.children) {
        pushLink(items, child, section.label, seen);
      }
      continue;
    }
    const href = section.href?.trim() ?? "";
    if (!href || href === "#" || section.disabled) continue;
    const id = `page:${href}`;
    if (seen.has(id)) continue;
    seen.add(id);
    items.push({
      id,
      label: section.label,
      description: "Go to page",
      href,
      kind: "page",
    });
  }
  return items;
}

const STAFFING_PAGE_CATALOG = flattenSections(clientSidebarSectionsForEdition("staffing"));
const SMB_PAGE_CATALOG = flattenSections(clientSidebarSectionsForEdition("smb"));

const STAFFING_FEATURED_HREFS = [
  "/admin_recruiter/home",
  APPLICATIONS_ROUTE,
  "/admin_recruiter/jobs",
  "/admin_recruiter/workers",
  "/admin_recruiter/messages",
  "/admin_recruiter/calendar/shifts",
  "/admin_recruiter/clients",
  "/admin_recruiter/help-support",
] as const;

const SMB_FEATURED_HREFS = [
  "/admin_recruiter/home",
  APPLICATIONS_ROUTE,
  "/admin_recruiter/jobs",
  "/admin_recruiter/workers",
  "/admin_recruiter/messages",
  "/admin_recruiter/calendar/shifts",
  "/admin_recruiter/facilities",
  "/admin_recruiter/help-support",
] as const;

function pageCatalog(edition?: Edition | null): AdminHeaderSearchItem[] {
  return edition === "smb" ? SMB_PAGE_CATALOG : STAFFING_PAGE_CATALOG;
}

function featuredPages(limit: number, edition?: Edition | null): AdminHeaderSearchItem[] {
  const catalog = pageCatalog(edition);
  const featuredHrefs = edition === "smb" ? SMB_FEATURED_HREFS : STAFFING_FEATURED_HREFS;
  const byHref = new Map(catalog.map((item) => [item.href, item]));
  const featured = featuredHrefs.map((href) => byHref.get(href)).filter(
    (item): item is AdminHeaderSearchItem => Boolean(item)
  );
  if (featured.length >= limit) return featured.slice(0, limit);
  const used = new Set(featured.map((item) => item.id));
  for (const item of catalog) {
    if (used.has(item.id)) continue;
    featured.push(item);
    used.add(item.id);
    if (featured.length >= limit) break;
  }
  return featured;
}

function pageHaystack(item: AdminHeaderSearchItem): string {
  const keywords = SECTION_KEYWORDS[item.label] ?? SECTION_KEYWORDS[item.description] ?? [];
  return `${item.label} ${item.description} ${keywords.join(" ")} ${item.href}`.toLowerCase();
}

export function getAdminHeaderSearchCatalog(edition?: Edition | null): AdminHeaderSearchItem[] {
  return pageCatalog(edition);
}

export function searchAdminHeaderPages(
  query: string,
  limit = 8,
  edition?: Edition | null
): AdminHeaderSearchItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return featuredPages(limit, edition);

  return pageCatalog(edition).map((item) => {
    const haystack = pageHaystack(item);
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
    .sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label))
    .slice(0, limit)
    .map((entry) => entry.item);
}

export function adminHeaderSearchShortcuts(query: string): AdminHeaderSearchItem[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const encoded = encodeURIComponent(trimmed);
  return [
    {
      id: `shortcut:applicants:${trimmed.toLowerCase()}`,
      label: `Search applicants for “${trimmed}”`,
      description: "Open Applicants with this query",
      href: applicantsResultsHref(trimmed),
      kind: "shortcut",
    },
    {
      id: `shortcut:jobs:${trimmed.toLowerCase()}`,
      label: `Search jobs for “${trimmed}”`,
      description: "Open Jobs with this query",
      href: `/admin_recruiter/jobs?q=${encoded}`,
      kind: "shortcut",
    },
    {
      id: `shortcut:workers:${trimmed.toLowerCase()}`,
      label: `Search workers for “${trimmed}”`,
      description: "Open Workers list",
      href: `/admin_recruiter/workers`,
      kind: "shortcut",
    },
  ];
}

export function applicantsResultsHref(query: string): string {
  const trimmed = query.trim();
  if (!trimmed) return APPLICATIONS_ROUTE;
  return `${APPLICATIONS_ROUTE}?q=${encodeURIComponent(trimmed)}`;
}

/** @deprecated Use applicantsResultsHref — old Candidates list is retired. */
export function candidatesResultsHref(query: string): string {
  return applicantsResultsHref(query);
}
