import { usesTenantQueryUrls } from "@/lib/tenant/tenant-vanity-url";

export type VercelProjectDomain = {
  name: string;
  verified: boolean;
  httpsReady?: boolean;
  projectId?: string;
  apexName?: string;
};

export type WaitForDomainHttpsOptions = {
  timeoutMs?: number;
  intervalMs?: number;
  attemptTimeoutMs?: number;
  probePath?: string;
};

const DEFAULT_HTTPS_WAIT_MS = 15_000;
const DEFAULT_HTTPS_POLL_MS = 500;
const DEFAULT_HTTPS_ATTEMPT_TIMEOUT_MS = 2_500;
const DEFAULT_HTTPS_PROBE_PATH = "/loader-logo.svg";

/**
 * Polls the newly registered custom subdomain over HTTPS until Vercel's edge
 * completes SSL/TLS issuance and responds without a handshake failure.
 */
export async function waitForDomainHttpsReady(
  host: string,
  options?: WaitForDomainHttpsOptions
): Promise<boolean> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_HTTPS_WAIT_MS;
  const intervalMs = options?.intervalMs ?? DEFAULT_HTTPS_POLL_MS;
  const attemptTimeoutMs = options?.attemptTimeoutMs ?? DEFAULT_HTTPS_ATTEMPT_TIMEOUT_MS;
  const probePath = options?.probePath ?? DEFAULT_HTTPS_PROBE_PATH;
  const deadline = Date.now() + timeoutMs;
  const probeUrl = `https://${host}${probePath}`;

  while (true) {
    const remainingMs = deadline - Date.now();
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      Math.max(100, Math.min(attemptTimeoutMs, Math.max(remainingMs, 100)))
    );

    try {
      const res = await fetch(probeUrl, {
        method: "HEAD",
        cache: "no-store",
        redirect: "manual",
        signal: controller.signal,
      });
      if (res.status < 500) {
        return true;
      }
    } catch {
      /* TLS handshake or network error while edge cert propagates */
    } finally {
      clearTimeout(timer);
    }

    const leftMs = deadline - Date.now();
    if (leftMs <= 0) {
      return false;
    }

    await new Promise((resolve) => setTimeout(resolve, Math.min(intervalMs, leftMs)));
  }
}

async function attachHttpsReadiness(
  domain: VercelProjectDomain,
  options?: { waitForHttps?: boolean; httpsReadyOptions?: WaitForDomainHttpsOptions }
): Promise<VercelProjectDomain> {
  if (!options?.waitForHttps || !domain.verified) {
    return domain;
  }
  const httpsReady = await waitForDomainHttpsReady(domain.name, options.httpsReadyOptions);
  return { ...domain, httpsReady };
}

function vercelConfig() {
  const token = process.env.VERCEL_TOKEN?.trim();
  const projectId = process.env.VERCEL_PROJECT_ID?.trim();
  const teamId = process.env.VERCEL_TEAM_ID?.trim();
  const rootDomain = process.env.ROOT_DOMAIN?.trim().toLowerCase();
  if (!token || !projectId || !teamId || !rootDomain) return null;
  return { token, projectId, teamId, rootDomain };
}

/** True when Vercel domain registration can run (server env). */
export function isVercelDomainRegistrationConfigured(): boolean {
  return vercelConfig() !== null;
}

/**
 * Registers `{slug}.{ROOT_DOMAIN}` on the Vercel project so Let's Encrypt can issue
 * per-subdomain SSL while DNS stays on Cloudflare (wildcard CNAME → Vercel).
 */
export async function registerTenantDomain(
  slug: string,
  options?: {
    origin?: string;
    waitForHttps?: boolean;
    httpsReadyOptions?: WaitForDomainHttpsOptions;
  }
): Promise<
  | { ok: true; skipped: false; domain: VercelProjectDomain }
  | { ok: true; skipped: true; reason: string }
> {
  if (options?.origin && usesTenantQueryUrls(new URL(options.origin).hostname)) {
    return { ok: true, skipped: true, reason: "Deployment uses tenant query URLs" };
  }
  const cfg = vercelConfig();
  if (!cfg) {
    return { ok: true, skipped: true, reason: "Vercel env not configured" };
  }

  const host = `${slug.trim().toLowerCase()}.${cfg.rootDomain}`;
  const url = new URL(
    `https://api.vercel.com/v10/projects/${cfg.projectId}/domains`
  );
  url.searchParams.set("teamId", cfg.teamId);

  const res = await fetch(url.toString(), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ name: host }),
  });

  const text = await res.text();
  let payload: { error?: { code?: string; message?: string }; name?: string; verified?: boolean } =
    {};
  try {
    payload = text ? (JSON.parse(text) as typeof payload) : {};
  } catch {
    /* non-JSON body */
  }

  if (res.ok) {
    const domain = await attachHttpsReadiness(
      {
        name: String(payload.name ?? host),
        verified: Boolean(payload.verified),
        projectId: cfg.projectId,
        apexName: cfg.rootDomain,
      },
      options
    );
    return {
      ok: true,
      skipped: false,
      domain,
    };
  }

  const code = payload.error?.code ?? "";
  const message = payload.error?.message ?? text;
  if (
    res.status === 409 ||
    code === "domain_already_in_use" ||
    /already/i.test(message)
  ) {
    // A conflict may mean the domain belongs to another project. Only accept
    // retries after confirming it exists on this exact project and team.
    const lookup = new URL(`https://api.vercel.com/v9/projects/${encodeURIComponent(cfg.projectId)}/domains/${encodeURIComponent(host)}`);
    lookup.searchParams.set("teamId", cfg.teamId);
    const existing = await fetch(lookup.toString(), {
      headers: { Authorization: `Bearer ${cfg.token}` }, cache: "no-store",
    });
    if (existing.ok) {
      const domain = await existing.json() as VercelProjectDomain;
      if (domain.name === host) {
        const checkedDomain = await attachHttpsReadiness(
          { ...domain, verified: domain.verified === true },
          options
        );
        return { ok: true, skipped: false, domain: checkedDomain };
      }
    }
  }

  throw new Error(`Vercel domain registration failed (${res.status}): ${message}`);
}
