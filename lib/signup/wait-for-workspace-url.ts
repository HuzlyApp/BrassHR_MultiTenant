export type WaitForWorkspaceOriginOptions = {
  timeoutMs?: number;
  intervalMs?: number;
  attemptTimeoutMs?: number;
  probePath?: string;
};

const DEFAULT_CLIENT_WAIT_MS = 12_000;
const DEFAULT_CLIENT_POLL_MS = 500;
const DEFAULT_CLIENT_ATTEMPT_TIMEOUT_MS = 2_500;
const DEFAULT_PROBE_PATH = "/loader-logo.svg";

function probeOriginImage(url: string, attemptTimeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;

    const cleanup = () => {
      img.onload = null;
      img.onerror = null;
      window.clearTimeout(timer);
    };

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(ok);
    };

    const timer = window.setTimeout(() => finish(false), attemptTimeoutMs);
    img.onload = () => finish(true);
    img.onerror = () => finish(false);
    img.src = url;
  });
}

/**
 * Waits until a newly provisioned cross-origin workspace URL answers an
 * HTTPS image probe cleanly, avoiding TLS handshake errors immediately after
 * subdomain creation. Resolves immediately for same-origin redirects.
 */
export async function waitForWorkspaceOriginReady(
  targetUrl: string,
  options?: WaitForWorkspaceOriginOptions
): Promise<boolean> {
  if (typeof window === "undefined" || typeof Image === "undefined") {
    return true;
  }

  let parsed: URL;
  try {
    parsed = new URL(targetUrl, window.location.origin);
  } catch {
    return true;
  }

  if (parsed.origin === window.location.origin || parsed.protocol !== "https:") {
    return true;
  }

  const timeoutMs = options?.timeoutMs ?? DEFAULT_CLIENT_WAIT_MS;
  const intervalMs = options?.intervalMs ?? DEFAULT_CLIENT_POLL_MS;
  const attemptTimeoutMs = options?.attemptTimeoutMs ?? DEFAULT_CLIENT_ATTEMPT_TIMEOUT_MS;
  const probePath = options?.probePath ?? DEFAULT_PROBE_PATH;
  const deadline = Date.now() + timeoutMs;
  let attempt = 0;

  while (true) {
    attempt += 1;
    const probeUrl = `${parsed.origin}${probePath}?probe=${Date.now()}-${attempt}`;
    const remainingMs = deadline - Date.now();
    const ok = await probeOriginImage(
      probeUrl,
      Math.max(100, Math.min(attemptTimeoutMs, Math.max(remainingMs, 100)))
    );
    if (ok) {
      return true;
    }

    const leftMs = deadline - Date.now();
    if (leftMs <= 0) {
      return false;
    }

    await new Promise((resolve) => setTimeout(resolve, Math.min(intervalMs, leftMs)));
  }
}
