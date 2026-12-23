// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/supabase-env", () => ({
  getSupabaseUrl: () => "https://project.supabase.co",
  getSupabaseAnonKey: () => "public-test-key",
}));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  mocks.createClient.mockReturnValue({ auth: {} });
});

async function newDocument() {
  vi.resetModules();
  const { getInvitationAuthClient } = await import("./invitation-auth-client");
  getInvitationAuthClient();
  return mocks.createClient.mock.lastCall![2].auth;
}

describe("invitation auth storage isolation", () => {
  it("resumes tab-local credentials after reload using a different broadcast channel", async () => {
    const original = await newDocument();
    original.storage.setItem(original.storageKey, "invite-session");
    original.storage.setItem(`${original.storageKey}-code-verifier`, "invite-verifier");
    const reloaded = await newDocument();
    expect(reloaded.storageKey).not.toBe(original.storageKey);
    expect(reloaded.storage.getItem(reloaded.storageKey)).toBe("invite-session");
    expect(reloaded.storage.getItem(`${reloaded.storageKey}-code-verifier`)).toBe("invite-verifier");
    reloaded.storage.removeItem(reloaded.storageKey);
    expect(original.storage.getItem(original.storageKey)).toBeNull();
  });

  it("never reads or changes staff cookies or localStorage", async () => {
    localStorage.setItem("staff-session", "admin");
    document.cookie = "staff-session=admin; path=/";
    const auth = await newDocument();
    auth.storage.setItem(auth.storageKey, "invite-session");
    expect(auth.storage.getItem(auth.storageKey)).toBe("invite-session");
    auth.storage.removeItem(auth.storageKey);
    expect(localStorage.getItem("staff-session")).toBe("admin");
    expect(localStorage.length).toBe(1);
    expect(document.cookie).toContain("staff-session=admin");
    expect(auth).toMatchObject({ persistSession: true, autoRefreshToken: false, detectSessionInUrl: false });
  });

  it("uses one client per document so Strict Mode does not create competing sessions", async () => {
    const { getInvitationAuthClient } = await import("./invitation-auth-client");
    expect(getInvitationAuthClient()).toBe(getInvitationAuthClient());
    expect(mocks.createClient).toHaveBeenCalledTimes(1);
  });
});
