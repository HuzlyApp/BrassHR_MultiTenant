// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  signOut: vi.fn(),
  browserSession: { user: { id: "staff" } as Record<string, unknown> },
  listener: null as null | ((event: string, session: unknown) => void),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/admin_recruiter/dashboard", useRouter: () => ({ replace: mocks.replace }) }));
vi.mock("@/lib/supabase-browser", () => ({ supabaseBrowser: { auth: {
  signOut: mocks.signOut,
  onAuthStateChange: (callback: typeof mocks.listener) => { mocks.listener = callback; return { data: { subscription: { unsubscribe: vi.fn() } } }; },
} } }));
vi.mock("@/lib/auth/browser-session", () => ({ getBrowserSession: async () => mocks.browserSession, isAuthLockContentionError: () => false }));
import IdleSessionGuard from "./IdleSessionGuard";
import { IDLE_SESSION_COOKIE, IDLE_TIMEOUT_MS } from "@/lib/auth/idle-session";
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
  vi.clearAllMocks();
  mocks.browserSession = { user: { id: "staff" } };
  mocks.signOut.mockResolvedValue({ error: null });
});
afterEach(() => { cleanup(); document.cookie = `${IDLE_SESSION_COOKIE}=; Path=/; Max-Age=0`; vi.useRealTimers(); vi.unstubAllGlobals(); });
describe("BUG-380 idle admin sessions", () => {
  it("keeps an idle session signed in when mounting, refreshing and returning after days", async () => {
    const previous = Date.now() - IDLE_TIMEOUT_MS + 1000;
    document.cookie = `${IDLE_SESSION_COOKIE}=${previous}; Path=/`;
    const fetcher = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    await act(async () => { render(<IdleSessionGuard />); });
    await act(async () => { mocks.listener?.("SIGNED_IN", { user: { id: "staff" } }); });
    expect(document.cookie).toContain(String(previous));

    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    vi.setSystemTime(new Date("2026-12-08T00:00:00Z"));
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); await vi.advanceTimersByTimeAsync(30_000); });
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("redirects with session_replaced without destroying a candidate cookie session (BUG-330)", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    mocks.browserSession = { user: { id: "staff-1", app_metadata: { role: "admin" } } };
    await act(async () => { render(<IdleSessionGuard />); });
    mocks.browserSession = { user: { id: "cand-1", app_metadata: { role: "candidate" } } };
    fetcher.mockResolvedValue(new Response("{}", { status: 401 }));
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.replace).toHaveBeenCalledWith("/admin?error=session_replaced");
  });
});

it("BUG-086 coalesces simultaneous checks for the same staff identity and checks freshly after completion", async () => {
 mocks.browserSession = {user: {id: "staff-1", app_metadata: {role: "admin"}}};
 let release!: (response: Response) => void;
 const fetcher = vi.fn(() => new Promise<Response>(resolve => {release = resolve;})); vi.stubGlobal("fetch", fetcher);
 await act(async () => {render(<IdleSessionGuard />);});
 await act(async () => {mocks.listener?.("INITIAL_SESSION", mocks.browserSession);mocks.listener?.("SIGNED_IN", mocks.browserSession);});
 expect(fetcher).toHaveBeenCalledTimes(1);
 await act(async () => release(new Response("{}", {status: 200})));
 await act(async () => {mocks.listener?.("TOKEN_REFRESHED", mocks.browserSession);});
 expect(fetcher).toHaveBeenCalledTimes(2);
 await act(async () => release(new Response("{}", {status: 200})));
});
