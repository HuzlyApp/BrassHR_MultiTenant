import { describe, expect, it } from "vitest";
import {
  ABSOLUTE_SESSION_TIMEOUT_MS,
  IDLE_TIMEOUT_MS,
  idleLogoutRedirectPath,
  isIdleSessionExpired,
  parseLastActivityMs,
  idleSessionCookieOptions,
} from "@/lib/auth/idle-session";

describe("parseLastActivityMs", () => {
  it("parses valid timestamps", () => {
    expect(parseLastActivityMs("1710000000000")).toBe(1710000000000);
  });

  it("rejects empty or invalid values", () => {
    expect(parseLastActivityMs(null)).toBeNull();
    expect(parseLastActivityMs("")).toBeNull();
    expect(parseLastActivityMs("abc")).toBeNull();
    expect(parseLastActivityMs("0")).toBeNull();
    expect(parseLastActivityMs("-1")).toBeNull();
  });
});

describe("isIdleSessionExpired", () => {
  const now = 1_700_000_000_000;

  it("retains the timestamp after the idle window so returning tabs cannot reset expiry", () => {
    expect(idleSessionCookieOptions().maxAge * 1000).toBeGreaterThan(IDLE_TIMEOUT_MS * 24);
  });

  it("is false when no activity has been recorded yet", () => {
    expect(isIdleSessionExpired(null, now)).toBe(false);
  });

  it("is false inside the idle window", () => {
    expect(isIdleSessionExpired(now - IDLE_TIMEOUT_MS + 1, now)).toBe(false);
  });

  it("keeps sessions valid past the former two-hour limit until ten hours", () => {
    const sessionStart = now - 9 * 60 * 60 * 1000;
    expect(isIdleSessionExpired(sessionStart, now, sessionStart)).toBe(false);
    expect(isIdleSessionExpired(null, now, sessionStart)).toBe(false);
    expect(isIdleSessionExpired(now, now, now - 10 * 60 * 60 * 1000)).toBe(false);
    expect(isIdleSessionExpired(now, now, now - 10 * 60 * 60 * 1000 - 1)).toBe(true);
    expect(isIdleSessionExpired(now - 10 * 60 * 60 * 1000 - 1, now)).toBe(true);
  });

  it("is true after the idle window", () => {
    expect(isIdleSessionExpired(now - IDLE_TIMEOUT_MS - 1, now)).toBe(true);
  });

  it("is true when session exceeds the 10-hour absolute ceiling (BUG-380)", () => {
    const sessionStart = now - ABSOLUTE_SESSION_TIMEOUT_MS - 1000;
    // Even with recent activity, absolute 10-hour ceiling expires session
    expect(isIdleSessionExpired(now - 10_000, now, sessionStart)).toBe(true);
  });

  it("is true when activity cookie is absent and session start is older than idle window (BUG-380)", () => {
    const sessionStart = now - IDLE_TIMEOUT_MS - 5000;
    expect(isIdleSessionExpired(null, now, sessionStart)).toBe(true);
  });

  it("is false when activity cookie is absent but session is brand new (BUG-380)", () => {
    const sessionStart = now - 10_000;
    expect(isIdleSessionExpired(null, now, sessionStart)).toBe(false);
  });
});

describe("idleLogoutRedirectPath", () => {
  it("sends applicants to worker sign-in", () => {
    expect(idleLogoutRedirectPath("/application/home")).toBe("/worker-signin?error=idle");
    expect(idleLogoutRedirectPath("/worker-onboarding")).toBe("/worker-signin?error=idle");
  });

  it("sends candidates back to candidate sign-in", () => {
    expect(idleLogoutRedirectPath("/application/candidate")).toBe("/candidate-signin?error=idle");
    expect(idleLogoutRedirectPath("/candidate-signin")).toBe("/candidate-signin?error=idle");
  });

  it("sends staff to admin login", () => {
    expect(idleLogoutRedirectPath("/admin_recruiter/dashboard")).toBe("/admin?error=idle");
    expect(idleLogoutRedirectPath("/godadmin/tenants")).toBe("/admin?error=idle");
    expect(idleLogoutRedirectPath("/admin_recruiter/dashboard", "session_replaced")).toBe(
      "/admin?error=session_replaced"
    );
  });
});
