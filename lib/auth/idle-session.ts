/** Cookie storing last user-activity timestamp (unix ms). Readable by client + middleware. */
export const IDLE_SESSION_COOKIE = "brasshr_last_activity";

/** Sign out after this much time with no user interaction. */
export const IDLE_TIMEOUT_MS = 10 * 60 * 60 * 1000;

/** Absolute maximum session duration ceiling (10 hours). */
export const ABSOLUTE_SESSION_TIMEOUT_MS = 10 * 60 * 60 * 1000;

/** How often the client may rewrite the activity cookie while the user is active. */
export const IDLE_ACTIVITY_THROTTLE_MS = 30_000;

/** How often the client re-checks idle expiry while a tab is open. */
export const IDLE_CHECK_INTERVAL_MS = 30_000;

export function parseLastActivityMs(value: string | null | undefined): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

/**
 * Returns true when a recorded activity timestamp is older than the idle window,
 * or when the session exceeds the absolute 10-hour ceiling.
 * If activity cookie is absent but session start is known, checks whether idle window has passed.
 */
export function isIdleSessionExpired(
  lastActivityMs: number | null,
  nowMs: number = Date.now(),
  sessionStartedAtMs?: number | null
): boolean {
  if (sessionStartedAtMs != null && Number.isFinite(sessionStartedAtMs)) {
    if (nowMs - sessionStartedAtMs > ABSOLUTE_SESSION_TIMEOUT_MS) return true;
  }
  if (lastActivityMs == null) {
    if (sessionStartedAtMs != null && Number.isFinite(sessionStartedAtMs)) {
      return nowMs - sessionStartedAtMs > IDLE_TIMEOUT_MS;
    }
    return false;
  }
  return nowMs - lastActivityMs > IDLE_TIMEOUT_MS;
}

// Keep the timestamp beyond the idle window so returning tabs cannot bootstrap a fresh session.
export function idleSessionCookieOptions(maxAgeSeconds: number = 400 * 24 * 60 * 60) {
  return {
    path: "/",
    sameSite: "lax" as const,
    maxAge: maxAgeSeconds,
  };
}

/** Login / sign-in destinations after an idle logout. */
export function idleLogoutRedirectPath(
  pathname: string,
  reason: "idle" | "session_replaced" = "idle"
): string {
  const query = `?error=${reason}`;
  if (
    pathname.startsWith("/application/candidate") ||
    pathname.startsWith("/candidate-signin")
  ) {
    return `/candidate-signin${query}`;
  }
  if (
    pathname.startsWith("/application") ||
    pathname === "/worker-onboarding" ||
    pathname.startsWith("/worker-signin")
  ) {
    return `/worker-signin${query}`;
  }
  if (pathname.startsWith("/godadmin")) {
    return `/admin${query}`;
  }
  return `/admin${query}`;
}
