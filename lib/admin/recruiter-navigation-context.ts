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

export function readRecentBreadcrumbs(excludeKey?: string | null): RecentBreadcrumbItem[] {
  const items = parseRecentBreadcrumbs(readStorage(RECENT_STORAGE_KEY));
  const filtered = excludeKey?.trim()
    ? items.filter((item) => item.key !== excludeKey.trim())
    : items;
  return filtered.slice(0, MAX_RECENT_BREADCRUMBS);
}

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
  };

  const existing = parseRecentBreadcrumbs(readStorage(RECENT_STORAGE_KEY));
  // Keep space for MAX_RECENT_BREADCRUMBS other items even when excluding the active page.
  const next = [normalized, ...existing.filter((entry) => entry.key !== key)].slice(
    0,
    MAX_RECENT_BREADCRUMBS + 1
  );

  const serialized = JSON.stringify(next);
  if (serialized === readStorage(RECENT_STORAGE_KEY)) return;
  writeStorage(RECENT_STORAGE_KEY, serialized);
  window.dispatchEvent(new Event(RECENT_BREADCRUMBS_EVENT));
}
