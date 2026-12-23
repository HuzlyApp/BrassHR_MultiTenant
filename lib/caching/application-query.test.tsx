// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import {
  ApplicationCacheScope,
  applicationQueryOptions,
  invalidateApplicationResources,
  useApplicationQuery,
  useCachedPageState,
} from "./application-query";
import {
  staffAccessQueryKey,
  type StaffAccessRecord,
} from "@/lib/admin/staff-access-cache";
import { StaffAccessSeed } from "@/lib/admin/hooks/use-staff-module-access";
import { invalidateJobsListCache } from "@/lib/lists/staff-list-session-cache";
import { applicationQueryKey, scopeKey } from "./policy";
import { createCacheTestWrapper, testScope } from "./test-wrapper";

beforeEach(() => vi.stubGlobal("BroadcastChannel", undefined));
afterEach(() => vi.unstubAllGlobals());

it("isolates tenant, user, role and facility permission revisions", () => {
  const base = scopeKey(testScope);
  for (const changed of [
    { tenantId: "b" },
    { userId: "b" },
    { role: "recruiter" },
    { accessRevision: "facility-b" },
  ]) {
    expect(scopeKey({ ...testScope, ...changed })).not.toBe(base);
  }
  expect(() => scopeKey({ ...testScope, tenantId: "" })).toThrow();
});

it("deduplicates requests and returns visited data synchronously without a loading indicator", async () => {
  const fetcher = vi.fn(async () => Response.json({ count: 1 }));
  vi.stubGlobal("fetch", fetcher);
  const client = new QueryClient();
  const wrapper = createCacheTestWrapper(client);
  const first = renderHook(
    () =>
      useApplicationQuery<{ count: number }>("clients", "/api/admin/clients"),
    { wrapper },
  );
  const second = renderHook(
    () => useApplicationQuery("clients", "/api/admin/clients"),
    { wrapper },
  );
  await waitFor(() => expect(first.result.current.data?.count).toBe(1));
  expect(fetcher).toHaveBeenCalledTimes(1);
  first.unmount();
  second.unmount();
  const revisit = renderHook(
    () => useApplicationQuery("clients", "/api/admin/clients"),
    { wrapper },
  );
  expect(revisit.result.current.data).toEqual({ count: 1 });
  expect(revisit.result.current.isLoading).toBe(false);
  expect(fetcher).toHaveBeenCalledTimes(1);
  revisit.unmount();
  client.clear();
});

it("shows stale data while a background refresh runs and preserves it if refresh fails", async () => {
  const client = new QueryClient();
  client.setQueryData(
    applicationQueryKey(testScope, "clients", "/clients"),
    { count: 1 },
    { updatedAt: Date.now() - 60_000 },
  );
  let reject!: (error: Error) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail;
        }),
    ),
  );
  const hook = renderHook(() => useApplicationQuery("clients", "/clients"), {
    wrapper: createCacheTestWrapper(client),
  });
  expect(hook.result.current.data).toEqual({ count: 1 });
  expect(hook.result.current.isLoading).toBe(false);
  await act(async () => {
    reject(new Error("offline"));
  });
  expect(hook.result.current.data).toEqual({ count: 1 });
  hook.unmount();
  client.clear();
});

it("invalidates dependent resources only within the current scope", async () => {
  const client = new QueryClient();
  const other = { ...testScope, tenantId: "tenant-b" };
  for (const scope of [testScope, other])
    for (const name of ["clients", "facilities", "dashboard", "settings"])
      client.setQueryData(applicationQueryKey(scope, name), {});
  await invalidateApplicationResources(client, testScope, "clients", false);
  expect(
    client.getQueryState(applicationQueryKey(testScope, "clients"))
      ?.isInvalidated,
  ).toBe(true);
  expect(
    client.getQueryState(applicationQueryKey(testScope, "dashboard"))
      ?.isInvalidated,
  ).toBe(true);
  expect(
    client.getQueryState(applicationQueryKey(testScope, "settings"))
      ?.isInvalidated,
  ).toBe(false);
  expect(
    client.getQueryState(applicationQueryKey(other, "clients"))?.isInvalidated,
  ).toBe(false);
  client.clear();
});

it("retains page state on remount and clears it with the query cache on logout", () => {
  const client = new QueryClient();
  const wrapper = createCacheTestWrapper(client);
  const first = renderHook(() => useCachedPageState("clients.page", 1), {
    wrapper,
  });
  act(() => first.result.current[1](4));
  first.unmount();
  const revisit = renderHook(() => useCachedPageState("clients.page", 1), {
    wrapper,
  });
  expect(revisit.result.current[0]).toBe(4);
  revisit.unmount();
  client.clear();
  const signedInAgain = renderHook(
    () => useCachedPageState("clients.page", 1),
    { wrapper },
  );
  expect(signedInAgain.result.current[0]).toBe(1);
  signedInAgain.unmount();
  client.clear();
});

it("does not retry authorization failures", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ error: "Forbidden" }, { status: 403 })),
  );
  const client = new QueryClient();
  await expect(
    client.fetchQuery(
      applicationQueryOptions(testScope, "clients", "/clients"),
    ),
  ).rejects.toThrow("Forbidden");
  expect(fetch).toHaveBeenCalledTimes(1);
  client.clear();
});

it("never loads protected data without a validated scope", async () => {
  vi.stubGlobal("fetch", vi.fn());
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const hook = renderHook(() => useApplicationQuery("clients", "/clients"), {
    wrapper,
  });
  await act(async () => {});
  await act(async () => {
    await hook.result.current.refetch();
  });
  expect(fetch).not.toHaveBeenCalled();
  expect(hook.result.current.data).toBeUndefined();
  hook.unmount();
  client.clear();
});

it.each([401, 403, 404, 410])(
  "hides a cached representation after a %i response",
  async (status) => {
    const client = new QueryClient();
    client.setQueryData(
      applicationQueryKey(testScope, "clients", "/clients"),
      { restricted: true },
      { updatedAt: Date.now() - 60_000 },
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: "Unavailable" }, { status })),
    );
    const hook = renderHook(() => useApplicationQuery("clients", "/clients"), {
      wrapper: createCacheTestWrapper(client),
    });
    await waitFor(() => expect(hook.result.current.isError).toBe(true));
    expect(hook.result.current.data).toBeUndefined();
    hook.unmount();
    client.clear();
  },
);

it("resets page state and removes the old partition when live permissions change", async () => {
  const client = new QueryClient();
  const accessKey = staffAccessQueryKey(testScope.tenantId);
  const access = {
    tenantId: testScope.tenantId,
    godAdmin: false,
    grants: [
      { key: "organization", canView: true, canEdit: true, canDelete: true },
    ],
    viewKeys: ["organization"],
    edition: "staffing",
  };
  client.setQueryData(accessKey, access);
  const hook = renderHook(
    () => useCachedPageState("selected-facility", "none"),
    { wrapper: createCacheTestWrapper(client) },
  );
  act(() => hook.result.current[1]("facility-a"));
  const previousKey = client
    .getQueryCache()
    .findAll({ queryKey: ["page-state"] })[0].queryKey;
  await act(async () => {
    client.setQueryData(accessKey, { ...access, grants: [] });
  });
  await waitFor(() => expect(hook.result.current[0]).toBe("none"));
  expect(client.getQueryData(previousKey)).toBeUndefined();
  hook.unmount();
  client.clear();
});

it("never renders another tenant's rows when the scope changes", async () => {
  const client = new QueryClient();
  client.setQueryData(applicationQueryKey(testScope, "clients", "/clients"), {
    name: "Tenant A",
  });
  client.setQueryData(["admin-header-data"], { tenant: "Tenant A" });
  vi.stubGlobal(
    "fetch",
    vi.fn(() => new Promise(() => {})),
  );
  function Rows() {
    const query = useApplicationQuery<{ name: string }>("clients", "/clients");
    return <p>{query.data?.name ?? "empty"}</p>;
  }
  function Tree({ tenantId }: { tenantId: string }) {
    return (
      <QueryClientProvider client={client}>
        <ApplicationCacheScope scope={{ ...testScope, tenantId }}>
          <Rows />
        </ApplicationCacheScope>
      </QueryClientProvider>
    );
  }
  const view = render(<Tree tenantId={testScope.tenantId} />);
  expect(screen.getByText("Tenant A")).toBeInTheDocument();
  view.rerender(<Tree tenantId="tenant-b" />);
  expect(screen.queryByText("Tenant A")).not.toBeInTheDocument();
  expect(screen.getByText("empty")).toBeInTheDocument();
  expect(
    client.getQueryData(applicationQueryKey(testScope, "clients", "/clients")),
  ).toBeUndefined();
  expect(client.getQueryData(["admin-header-data"])).toBeUndefined();
  view.unmount();
  client.clear();
});

it("cancels pre-mutation reads so a late response cannot replace the refreshed rows", async () => {
  const client = new QueryClient();
  const key = applicationQueryKey(testScope, "clients", "/clients");
  client.setQueryData(key, { count: 0 }, { updatedAt: Date.now() - 60_000 });
  let finishOld!: (value: Response) => void;
  const request = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finishOld = resolve;
        }),
    )
    .mockResolvedValue(Response.json({ count: 2 }));
  vi.stubGlobal("fetch", request);
  const hook = renderHook(
    () => useApplicationQuery<{ count: number }>("clients", "/clients"),
    { wrapper: createCacheTestWrapper(client) },
  );
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  await act(async () => {
    await invalidateApplicationResources(client, testScope, "clients", false);
  });
  await waitFor(() => expect(hook.result.current.data?.count).toBe(2));
  expect(request.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => {
    finishOld(Response.json({ count: 1 }));
  });
  expect(hook.result.current.data?.count).toBe(2);
  hook.unmount();
  client.clear();
});

it("broadcasts scoped invalidation metadata without query payloads", async () => {
  const channels = new Set<Channel>();
  const messages: unknown[] = [];
  class Channel {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    constructor() {
      channels.add(this);
    }
    postMessage(data: unknown) {
      messages.push(data);
      for (const channel of channels)
        if (channel !== this) channel.onmessage?.({ data });
    }
    close() {
      channels.delete(this);
    }
  }
  vi.stubGlobal("BroadcastChannel", Channel);
  const sender = new QueryClient();
  const receiver = new QueryClient();
  const key = applicationQueryKey(testScope, "clients");
  receiver.setQueryData(key, { restrictedPayload: true });
  const view = render(<span>listening</span>, {
    wrapper: createCacheTestWrapper(receiver),
  });
  await act(async () => {
    await invalidateApplicationResources(sender, testScope, "clients");
  });
  await waitFor(() =>
    expect(receiver.getQueryState(key)?.isInvalidated).toBe(true),
  );
  expect(messages).toEqual([
    {
      scope: scopeKey(testScope),
      resource: "clients",
      source: expect.any(String),
    },
  ]);
  view.unmount();
  sender.clear();
  receiver.clear();
});

it("keeps the staff access seed mounted when a live permission revision replaces page state", async () => {
  const client = new QueryClient();
  const initialAccess: StaffAccessRecord = {
    tenantId: testScope.tenantId,
    godAdmin: false,
    grants: [
      { key: "organization", canView: true, canEdit: true, canDelete: true },
    ],
    viewKeys: ["organization"],
    edition: "staffing",
  };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <StaffAccessSeed initialAccess={initialAccess}>
        <ApplicationCacheScope scope={testScope}>
          {children}
        </ApplicationCacheScope>
      </StaffAccessSeed>
    </QueryClientProvider>
  );
  const hook = renderHook(() => useCachedPageState("page", 1), { wrapper });
  act(() => hook.result.current[1](3));
  const updatedAccess = { ...initialAccess, grants: [], viewKeys: [] };
  await act(async () => {
    client.setQueryData(staffAccessQueryKey(testScope.tenantId), updatedAccess);
  });
  await waitFor(() => expect(hook.result.current[0]).toBe(1));
  expect(client.getQueryData(staffAccessQueryKey(testScope.tenantId))).toEqual(
    updatedAccess,
  );
  hook.unmount();
  client.clear();
});

it("bridges an existing job invalidator to dependent shared queries without looping", async () => {
  const client = new QueryClient();
  const key = applicationQueryKey(testScope, "dashboard");
  client.setQueryData(key, { count: 1 });
  const view = render(<span>listening</span>, {
    wrapper: createCacheTestWrapper(client),
  });
  await act(async () => {
    invalidateJobsListCache();
  });
  await waitFor(() =>
    expect(client.getQueryState(key)?.isInvalidated).toBe(true),
  );
  view.unmount();
  client.clear();
});

it("does not refresh a mutation twice when its own broadcast returns to the same client", async () => {
  const channels = new Set<Channel>();
  class Channel {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    constructor() {
      channels.add(this);
    }
    postMessage(data: unknown) {
      for (const channel of channels)
        if (channel !== this) channel.onmessage?.({ data });
    }
    close() {
      channels.delete(this);
    }
  }
  vi.stubGlobal("BroadcastChannel", Channel);
  const request = vi.fn(async () => Response.json({ count: 1 }));
  vi.stubGlobal("fetch", request);
  const client = new QueryClient();
  const hook = renderHook(() => useApplicationQuery("clients", "/clients"), {
    wrapper: createCacheTestWrapper(client),
  });
  await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
  await act(async () => {
    await invalidateApplicationResources(client, testScope, "clients");
  });
  expect(request).toHaveBeenCalledTimes(2);
  hook.unmount();
  client.clear();
});
