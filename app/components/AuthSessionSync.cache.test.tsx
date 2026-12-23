// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
import { act, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  status: "signed_out",
  callback: null as
    ((event: string, session: { user: { id: string } } | null) => void) | null,
  replace: vi.fn(),
  refresh: vi.fn(),
  signOut: vi.fn(),
  clearLists: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/admin_recruiter/clients",
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh }),
}));
vi.mock("@/lib/lists/staff-list-session-cache", () => ({
  clearStaffListSessionCache: mocks.clearLists,
}));
vi.mock("@/lib/supabase-browser", () => ({
  supabaseBrowser: {
    auth: {
      signOut: mocks.signOut,
      onAuthStateChange: (callback: typeof mocks.callback) => {
        mocks.callback = callback;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
    },
  },
}));
vi.mock("@/lib/auth/browser-session", () => ({
  getBrowserSession: async () => null,
  isAuthLockContentionError: () => false,
}));
vi.mock("@/lib/auth/cross-tab-session-sync", () => ({
  createAuthSyncBus: () => ({
    subscribe: () => () => {},
    publish: vi.fn(),
    close: vi.fn(),
  }),
  reconcileAuthSessionFromStorage: () => ({
    status: mocks.status,
    userId: "user-a",
  }),
  isSessionGuardedPath: () => true,
  isAuthEntryPath: () => false,
  authSyncEventFromAuthChange: () => "signed_in",
}));
import AuthSessionSync from "./AuthSessionSync";

beforeEach(() => {
  mocks.status = "signed_out";
  mocks.callback = null;
  vi.clearAllMocks();
});

it.each(["signed_out", "rejected"])(
  "clears every query partition for a reconciled %s session",
  async (status) => {
    mocks.status = status;
    const client = new QueryClient();
    client.setQueryData(["application", "old-scope", "clients"], {
      restricted: true,
    });
    client.setQueryData(
      ["page-state", "old-scope", "filters"],
      "private search",
    );
    const view = render(
      <QueryClientProvider client={client}>
        <AuthSessionSync />
      </QueryClientProvider>,
    );
    await act(async () => mocks.callback?.("INITIAL_SESSION", null));
    await waitFor(() =>
      expect(client.getQueryCache().getAll()).toHaveLength(0),
    );
    expect(mocks.clearLists).toHaveBeenCalled();
    view.unmount();
    client.clear();
  },
);

it("clears cached data when the same user's permissions/profile are updated", async () => {
  const client = new QueryClient();
  const view = render(
    <QueryClientProvider client={client}>
      <AuthSessionSync />
    </QueryClientProvider>,
  );
  await act(async () =>
    mocks.callback?.("SIGNED_IN", { user: { id: "user-a" } }),
  );
  client.setQueryData(["application", "old-permissions", "clients"], {
    restricted: true,
  });
  await act(async () =>
    mocks.callback?.("USER_UPDATED", { user: { id: "user-a" } }),
  );
  expect(client.getQueryCache().getAll()).toHaveLength(0);
  view.unmount();
  client.clear();
});
