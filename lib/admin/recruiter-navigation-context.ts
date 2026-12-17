export type RecruiterNavContext = {
  from?: string;
  jobId?: string;
  jobTitle?: string;
};

export type RecentBreadcrumbKind =
  | "dashboard"
  | "jobs"
  | "job"
  | "applicants"
  | "applicant"
  | "ai-analysis"
  | "hiring-journey";

export type RecentBreadcrumbItem = {
  key: string;
  label: string;
  sublabel?: string;
  href: string;
  kind: RecentBreadcrumbKind;
  /**
   * Pages sharing a group replace each other at the end of the trail instead of
   * stacking (e.g. switching tabs on one applicant, or stepping through applicants
   * on the review screen).
   */
  replaceGroup?: string;
};

export const MAX_RECENT_BREADCRUMBS = 5;
export const RECENT_BREADCRUMBS_EVENT = "brasshr:recruiter-recent-breadcrumbs";

const RECENT_STORAGE_KEY = "brasshr:recruiter-recent-pages";
const LAST_APPLICANTS_PREFIX = "brasshr:last-applicants-url:";
const JOB_TITLE_PREFIX = "brasshr:job-title:";

function readStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private browsing failures.
  }
}

export function readClientNavContext(): RecruiterNavContext {
  if (typeof window === "undefined") return {};
  const params = new URLSearchParams(window.location.search);
  const from = params.get("from")?.trim() || undefined;
  const jobId = params.get("jobId")?.trim() || undefined;
  const jobTitle = params.get("jobTitle")?.trim() || undefined;
  return { from, jobId, jobTitle };
}

export function appendNavContextParams(
  href: string,
  ctx?: RecruiterNavContext | null
): string {
  if (!ctx) return href;
  const from = ctx.from?.trim();
  const jobId = ctx.jobId?.trim();
  const jobTitle = ctx.jobTitle?.trim();
  if (!from && !jobId && !jobTitle) return href;

  const [base, existingQuery = ""] = href.split("?");
  const params = new URLSearchParams(existingQuery);
  if (from && !params.has("from")) params.set("from", from);
  if (jobId && !params.has("jobId")) params.set("jobId", jobId);
  if (jobTitle && !params.has("jobTitle")) params.set("jobTitle", jobTitle);
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

export function rememberJobTitle(jobId?: string | null, jobTitle?: string | null): void {
  const id = jobId?.trim();
  const title = jobTitle?.trim();
  if (!id || !title) return;
  writeStorage(`${JOB_TITLE_PREFIX}${id}`, title);
}

export function getRememberedJobTitle(jobId?: string | null): string | null {
  const id = jobId?.trim();
  if (!id) return null;
  return readStorage(`${JOB_TITLE_PREFIX}${id}`)?.trim() || null;
}

const SMB_STAFFING_ACTIVITY_VALUES = new Set([
  "at_msp_submission",
  "submitted_to_msp",
  "approved_by_msp",
  "rejected_by_msp",
  "presented_to_client",
  "selected_by_client",
  "rejected_by_client",
]);

const SMB_STAFFING_APPLICANT_TABS = new Set([
  "submitted-to-msp",
  "at_msp",
  "at-msp",
  "msp",
  "msp_submitted",
  "client_submission",
]);

/** Strip staffing-only query params (e.g. `activity=at_msp_submission`) from SMB links/breadcrumbs. */
export function sanitizeRecruiterHrefForEdition(
  href: string,
  edition?: "smb" | "staffing" | null
): string {
  if (edition !== "smb" || !href.includes("?")) return href;
  const [base, existingQuery = ""] = href.split("?");
  if (!existingQuery) return href;
  const params = new URLSearchParams(existingQuery);
  let changed = false;

  if (base.startsWith("/admin_recruiter/applications")) {
    const activity = params.get("activity")?.trim().toLowerCase() ?? "";
    if (activity && (SMB_STAFFING_ACTIVITY_VALUES.has(activity) || activity.includes("msp"))) {
      params.delete("activity");
      changed = true;
    }
    const tab = params.get("tab")?.trim().toLowerCase() ?? "";
    if (tab && SMB_STAFFING_APPLICANT_TABS.has(tab)) {
      params.delete("tab");
      changed = true;
    }
    for (const key of ["client", "clientId", "msp"]) {
      if (params.has(key)) {
        params.delete(key);
        changed = true;
      }
    }
  } else if (base.startsWith("/admin_recruiter/jobs")) {
    const tab = params.get("tab")?.trim().toLowerCase() ?? "";
    if (tab === "msp" || tab === "internal") {
      params.delete("tab");
      changed = true;
    }
  }

  if (!changed) return href;
  const nextQuery = params.toString();
  return nextQuery ? `${base}?${nextQuery}` : base;
}

export function rememberApplicantsListUrl(
  jobId: string | null | undefined,
  url: string
): void {
  const trimmedUrl = url.trim();
  if (!trimmedUrl.startsWith("/admin_recruiter/applications")) return;
  const bucket = jobId?.trim() || "all";
  writeStorage(`${LAST_APPLICANTS_PREFIX}${bucket}`, trimmedUrl);
}

export function getRememberedApplicantsListUrl(jobId?: string | null): string {
  const id = jobId?.trim();
  const bucket = id || "all";
  const remembered = readStorage(`${LAST_APPLICANTS_PREFIX}${bucket}`);
  if (remembered && remembered.startsWith("/admin_recruiter/applications")) {
    return remembered;
  }
  return id
    ? `/admin_recruiter/applications?jobId=${encodeURIComponent(id)}`
    : "/admin_recruiter/applications";
}

function parseRecentBreadcrumbs(raw: string | null): RecentBreadcrumbItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RecentBreadcrumbItem =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as RecentBreadcrumbItem).key === "string" &&
        typeof (item as RecentBreadcrumbItem).label === "string" &&
        typeof (item as RecentBreadcrumbItem).href === "string"
    );
  } catch {
    return [];
  }
}

/**
 * Navigation trail in visit order (oldest first). When the active page is already
 * in the trail (user went back), everything from it onward is dropped.
 */
export function readRecentBreadcrumbs(excludeKey?: string | null): RecentBreadcrumbItem[] {
  const items = parseRecentBreadcrumbs(readStorage(RECENT_STORAGE_KEY));
  const key = excludeKey?.trim();
  const activeIndex = key ? items.findIndex((item) => item.key === key) : -1;
  const before = activeIndex >= 0 ? items.slice(0, activeIndex) : items;
  return before.slice(-MAX_RECENT_BREADCRUMBS);
}

/**
 * Records a visit on the navigation trail. Revisiting a page truncates the trail
 * back to it (like browser back); a page in the same replaceGroup as the last
 * entry replaces it.
 */
export function recordRecentBreadcrumb(item: RecentBreadcrumbItem): void {
  if (typeof window === "undefined") return;
  const key = item.key.trim();
  const label = item.label.trim();
  const href = item.href.trim();
  if (!key || !label || !href) return;

  const normalized: RecentBreadcrumbItem = {
    ...item,
    key,
    label,
    href,
    sublabel: item.sublabel?.trim() || undefined,
    replaceGroup: item.replaceGroup?.trim() || undefined,
  };

  const existing = parseRecentBreadcrumbs(readStorage(RECENT_STORAGE_KEY));
  const existingIndex = existing.findIndex((entry) => entry.key === key);
  let base = existingIndex >= 0 ? existing.slice(0, existingIndex) : existing;
  const last = base[base.length - 1];
  if (last && normalized.replaceGroup && last.replaceGroup === normalized.replaceGroup) {
    base = base.slice(0, -1);
  }
  // Keep MAX_RECENT_BREADCRUMBS previous pages plus the active one.
  const next = [...base, normalized].slice(-(MAX_RECENT_BREADCRUMBS + 1));

  const serialized = JSON.stringify(next);
  if (serialized === readStorage(RECENT_STORAGE_KEY)) return;
  writeStorage(RECENT_STORAGE_KEY, serialized);
  window.dispatchEvent(new Event(RECENT_BREADCRUMBS_EVENT));
}
