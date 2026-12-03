import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  isolatedSession: null as null | { access_token: string; user: { id: string; app_metadata?: Record<string, unknown> } },
  sharedSession: null as null | { access_token: string; user: { id: string; app_metadata?: Record<string, unknown> } },
  isolatedSignOut: vi.fn(async () => ({ error: null })),
  sharedSignOut: vi.fn(async () => ({ error: null })),
  createClientCalls: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/lib/supabase-env", () => ({
  getSupabaseUrl: () => "https://test.supabase.co",
  getSupabaseAnonKey: () => "anon-key",
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: (_url: string, _key: string, options: Record<string, unknown>) => {
    mocks.createClientCalls.push(options);
    return {
      auth: {
        getSession: async () => ({ data: { session: mocks.isolatedSession } }),
        refreshSession: async () => ({ data: { session: mocks.isolatedSession } }),
        signOut: mocks.isolatedSignOut,
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
      },
    };
  },
}));

vi.mock("@/lib/supabase-browser", () => ({
  supabaseBrowser: {
    auth: {
      getSession: async () => ({ data: { session: mocks.sharedSession } }),
      refreshSession: async () => ({ data: { session: mocks.sharedSession } }),
      signOut: mocks.sharedSignOut,
    },
  },
}));

import {
  getPortalAuthAccessToken,
  getPortalAuthClient,
  signOutPortalAuth,
} from "./supabase-applicant-browser";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isolatedSession = null;
  mocks.sharedSession = null;
});

describe("isolated portal auth client (BUG-330)", () => {
  it("stores candidate/worker sessions in an isolated storageKey rather than the shared cookie jar", async () => {
    getPortalAuthClient();
    expect(mocks.createClientCalls[0]?.auth).toMatchObject({
      storageKey: "brasshr-portal-auth",
      persistSession: true,
    });
  });

  it("ignores staff/admin sessions in supabaseBrowser and prefers isolated candidate tokens", async () => {
    mocks.sharedSession = {
      access_token: "admin-jwt",
      user: { id: "admin-1", app_metadata: { role: "admin" } },
    };
    expect(await getPortalAuthAccessToken()).toBeNull();

    mocks.isolatedSession = {
      access_token: "candidate-jwt",
      user: { id: "cand-1", app_metadata: { role: "candidate" } },
    };
    expect(await getPortalAuthAccessToken()).toBe("candidate-jwt");
  });

  it("never signs out an active staff/admin cookie session when a candidate signs out", async () => {
    mocks.isolatedSession = {
      access_token: "candidate-jwt",
      user: { id: "cand-1", app_metadata: { role: "candidate" } },
    };
    mocks.sharedSession = {
      access_token: "admin-jwt",
      user: { id: "admin-1", app_metadata: { role: "admin" } },
    };

    await signOutPortalAuth();
    expect(mocks.isolatedSignOut).toHaveBeenCalledWith({ scope: "local" });
    expect(mocks.sharedSignOut).not.toHaveBeenCalled();
  });
});
