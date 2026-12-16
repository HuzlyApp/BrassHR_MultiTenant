import { ADMIN_RECRUITER_HOME_ROUTE } from "@/app/admin_recruiter/components/sidebar-config";
import {
  extractTenantSubdomainLabel,
  getEffectiveRootDomain,
  isRootDomainHost,
  normalizeHostHeader,
} from "@/lib/tenant/tenant-host-resolution";

export function pickTenantVanityLabel(tenant: {
  subdomain?: string | null;
  slug?: string | null;
}): string | null {
  const subdomain = tenant.subdomain?.trim().toLowerCase();
  if (subdomain && subdomain.length >= 2) return subdomain;
  const slug = tenant.slug?.trim().toLowerCase();
  if (slug && slug.length >= 2) return slug;
  return null;
}

export function buildTenantVanityOrigin(
  subdomainLabel: string,
  options?: { protocol?: "http" | "https"; rootDomain?: string }
): string {
  const label = subdomainLabel.trim().toLowerCase();
  const root = options?.rootDomain?.trim().toLowerCase() || getEffectiveRootDomain();
  const protocol = options?.protocol ?? "https";
  return `${protocol}://${label}.${root}`;
}

export function buildTenantVanityUrl(
  subdomainLabel: string,
  path: string,
  options?: { protocol?: "http" | "https"; rootDomain?: string }
): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return new URL(normalizedPath, buildTenantVanityOrigin(subdomainLabel, options)).href;
}

function isLocalDevHostname(hostname: string | null | undefined): boolean {
  const host = hostname?.trim().toLowerCase() ?? "";
  return (
    !host ||
    host === "localhost" ||
    host.startsWith("127.0.0.1") ||
    host === "[::1]" ||
    host === "::1"
  );
}

/**
 * Preview deploys (`*.vercel.app`) have no `{tenant}.…` host.
 * Sending the recruiter there makes sidebar clicks fail and full page loads go blank.
 */
function isUnsupportedVanityHost(hostname: string | null | undefined): boolean {
  const host = hostname?.trim().toLowerCase() ?? "";
  if (!host) return false;
  return (
    host === "vercel.app" ||
    host === "vercel.sh" ||
    host.endsWith(".vercel.app") ||
    host.endsWith(".vercel.sh")
  );
}

/** Local and Vercel deployment hosts resolve tenants by query, without custom DNS. */
export function usesTenantQueryUrls(hostname: string): boolean {
  return isLocalDevHostname(hostname) || isUnsupportedVanityHost(hostname);
}

/**
 * Owner signup handoff: a deployment served from a host that is neither the root domain
 * (`brasshr.com`, `www.brasshr.com`) nor a `{tenant}.{root}` vanity host — e.g.
 * `www.testing.brasshr.com` while ROOT_DOMAIN is `brasshr.com` — must keep the new owner on
 * its own origin. Sending them to `{workspace}.{root}` leaves the session cookies behind.
 */
export function usesSignupTenantQueryUrls(hostname: string, rootDomain?: string): boolean {
  if (usesTenantQueryUrls(hostname)) return true;
  const host = normalizeHostHeader(hostname);
  const root = rootDomain?.trim().toLowerCase() || getEffectiveRootDomain();
  if (!host || !root) return false;
  return !isRootDomainHost(host, root) && !extractTenantSubdomainLabel(host, root);
}

export function buildTenantWorkspaceUrl(tenant: { slug: string; subdomain: string }, path: string, options: {
  origin?: string;
  rootDomain?: string;
  /** Keep the tenant on `origin` with `?tenant=` even on a host that normally uses vanity URLs. */
  queryMode?: boolean;
} = {}): string {
  if (options.origin && (options.queryMode || usesTenantQueryUrls(new URL(options.origin).hostname))) {
    const url = new URL(path, options.origin);
    // Slugs stay stable even when the production subdomain is edited.
    url.searchParams.set("tenant", tenant.slug);
    return url.href;
  }
  return buildTenantVanityUrl(tenant.subdomain, path, { rootDomain: options.rootDomain });
}

/**
 * Launch Pad domain success / preview label.
 * Local & staging: `{origin}/?tenant={subdomain}`
 * Production vanity: `{subdomain}.{rootDomain}`
 */
export function buildLaunchPadDomainDisplayUrl(params: {
  subdomain: string;
  rootDomain?: string;
  origin?: string | null;
}): string {
  const subdomain = params.subdomain.trim().toLowerCase();
  if (!subdomain) return "";
  const rootDomain = params.rootDomain?.trim().toLowerCase() || getEffectiveRootDomain();
  const origin = params.origin?.trim() || "";
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (usesTenantQueryUrls(parsed.hostname)) {
        const url = new URL("/", parsed.origin);
        url.searchParams.set("tenant", subdomain);
        return url.href;
      }
    } catch {
      // Fall through to vanity host label.
    }
  }
  return `${subdomain}.${rootDomain}`;
}

/** Recruiter dashboard routes should open on the tenant vanity host when available. */
export function shouldUseTenantVanityHost(path: string): boolean {
  const pathname = path.split("?")[0]?.trim() || "";
  return pathname.startsWith("/admin_recruiter") || pathname === ADMIN_RECRUITER_HOME_ROUTE;
}

/**
 * When a recruiter has a vanity subdomain, keep dashboard URLs on `{subdomain}.{root}`.
 * Returns a relative path when already on the correct host (or in local dev).
 */
export function resolveRecruiterDashboardUrl(params: {
  path: string;
  tenantSubdomain: string | null;
  currentHostname?: string | null;
  protocol?: "http" | "https";
  rootDomain?: string;
}): string {
  const path = params.path.startsWith("/") ? params.path : `/${params.path}`;
  const tenantSubdomain = params.tenantSubdomain?.trim().toLowerCase() || null;
  if (!tenantSubdomain || !shouldUseTenantVanityHost(path)) return path;

  const root = params.rootDomain?.trim().toLowerCase() || getEffectiveRootDomain();
  const host = params.currentHostname?.trim().toLowerCase() ?? null;

  if (isLocalDevHostname(host)) return path;
  if (isUnsupportedVanityHost(host) || isUnsupportedVanityHost(root)) return path;

  const vanityHost = `${tenantSubdomain}.${root}`;
  if (host === vanityHost) return path;

  const protocol = params.protocol ?? "https";
  if (host && isRootDomainHost(host, root)) {
    return buildTenantVanityUrl(tenantSubdomain, path, { protocol, rootDomain: root });
  }

  if (host && host.endsWith(`.${root}`) && host !== vanityHost) {
    return buildTenantVanityUrl(tenantSubdomain, path, { protocol, rootDomain: root });
  }

  return path;
}

type HeaderReader = { get(name: string): string | null };

/**
 * Next.js App Router client navigations and prefetches.
 * A cross-origin redirect on these requests makes the router drop the click
 * (`Failed to fetch RSC payload`) instead of opening the page.
 * Full document loads do not send these headers and can still change host.
 */
export function isAppRouterFlightRequest(
  headers: HeaderReader,
  searchParams?: { has(name: string): boolean } | null
): boolean {
  if (headers.get("rsc") != null) return true;
  if (headers.get("next-router-prefetch") != null) return true;
  if (headers.get("next-router-segment-prefetch") != null) return true;
  if (headers.get("next-router-state-tree") != null) return true;
  const accept = headers.get("accept") ?? "";
  if (accept.includes("text/x-component")) return true;
  if (searchParams?.has("_rsc")) return true;
  return false;
}
