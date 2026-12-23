// @vitest-environment happy-dom
import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import {
  ApplicationScopeContext,
  ApiQueryError,
  useApplicationQuery,
} from "./application-query";
import { CachedRouteContent, useRememberCachedRoute } from "./cached-route";
import { applicationQueryKey, scopeKey } from "./policy";
import { testScope } from "./test-wrapper";

const route = "/admin_recruiter/clients";
const url = "/api/admin/clients?page=2&limit=5&q=test";
const key = applicationQueryKey(testScope, "clients", url);
afterEach(() => vi.unstubAllGlobals());
function setup(scope: typeof testScope | null = testScope) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <ApplicationScopeContext.Provider value={scope}>
          {children}
        </ApplicationScopeContext.Provider>
      </QueryClientProvider>
    );
  }
  return { client, wrapper: Wrapper };
}
function CachedView() {
  return <p>Cached page two</p>;
}
function remember(client: QueryClient, readUrl = url) {
  client.setQueryData(["page-route", scopeKey(testScope), route], {
    resource: "clients",
    url: readUrl,
    View: CachedView,
  });
}
function Boundary({ path = route }: { path?: string }) {
  return <CachedRouteContent route={path} fallback={<p>Loading page</p>} />;
}

it("uses only the exact route and selected query; cold and unregistered routes retain their fallback", () => {
  const { client, wrapper } = setup();
  remember(client);
  const view = render(<Boundary />, { wrapper });
  expect(screen.getByText("Loading page")).toBeTruthy();
  act(() => {
    client.setQueryData(
      applicationQueryKey(testScope, "clients", "/api/admin/clients?page=1"),
      { clients: [] },
    );
  });
  expect(screen.getByText("Loading page")).toBeTruthy();
  act(() => {
    client.setQueryData(key, { clients: [] });
  });
  expect(screen.getByText("Cached page two")).toBeTruthy();
  view.rerender(<Boundary path="/admin_recruiter/settings" />);
  expect(screen.getByText("Loading page")).toBeTruthy();
});

it.each([
  null,
  { ...testScope, tenantId: "other" },
  { ...testScope, userId: "other" },
  { ...testScope, accessRevision: "restricted" },
  { ...testScope, role: "recruiter" },
])(
  "does not use a renderer or data from another access scope (%j)",
  (scope) => {
    const { client, wrapper } = setup(scope);
    remember(client);
    client.setQueryData(key, { clients: [] });
    render(<Boundary />, { wrapper });
    expect(screen.getByText("Loading page")).toBeTruthy();
    expect(screen.queryByText("Cached page two")).toBeNull();
  },
);

it.each([401, 403, 404, 410])(
  "removes cached content immediately when the read is rejected with %s",
  async (status) => {
    const { client, wrapper } = setup();
    remember(client);
    client.setQueryData(key, { clients: [] });
    render(<Boundary />, { wrapper });
    expect(screen.getByText("Cached page two")).toBeTruthy();
    await act(async () => {
      await client
        .fetchQuery({
          queryKey: key,
          staleTime: 0,
          queryFn: async () => {
            throw new ApiQueryError("Denied", status);
          },
        })
        .catch(() => {});
    });
    expect(screen.getByText("Loading page")).toBeTruthy();
  },
);

it("registers the visited view and reuses its real data during a stale background refresh", async () => {
  window.history.replaceState(null, "", route);
  const { client, wrapper } = setup();
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ name: "Existing rows" }));
  vi.stubGlobal("fetch", fetcher);
  function Directory() {
    const query = useApplicationQuery<{ name: string }>("clients", url);
    useRememberCachedRoute("clients", url, Directory);
    return <p>{query.data?.name ?? "Loading directory"}</p>;
  }
  const visited = render(<Directory />, { wrapper });
  await screen.findByText("Existing rows");
  visited.unmount();
  await client.invalidateQueries({ queryKey: key, refetchType: "none" });
  let finish!: (response: Response) => void;
  fetcher.mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
  );
  render(<Boundary />, { wrapper });
  expect(screen.getByText("Existing rows")).toBeTruthy();
  expect(screen.queryByText("Loading page")).toBeNull();
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  await act(async () => {
    finish(Response.json({ name: "Updated rows" }));
  });
  await screen.findByText("Updated rows");
  expect(screen.queryByText("Loading directory")).toBeNull();
});
