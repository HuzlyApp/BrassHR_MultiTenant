// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useCallback, useEffect } from "react";
import { CachedRouteContent } from "./cached-route";
import {
  withScreenCache,
  useScreenFetch,
  useScreenLoading,
  useScreenRefresh,
  useScreenState,
} from "./screen-cache";
import { createCacheTestWrapper, testScope } from "./test-wrapper";
import { applicationQueryKey, scopeKey } from "./policy";
import {
  observeScreenMutations,
  screenResourceForApi,
} from "./screen-cache-policy";

const route = "/admin_recruiter/reports";
beforeEach(() => vi.stubGlobal("BroadcastChannel", undefined));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function Directory() {
  const request = useScreenFetch();
  const [rows, setRows] = useScreenState<string[]>("Directory.rows", [], true);
  const [filter, setFilter] = useScreenState("Directory.filter", "");
  const [loading, setLoading] = useScreenLoading(true, "Directory.rows");
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await request("/api/admin/reports/example");
      if (r.ok) setRows((await r.json()).rows);
    } finally {
      setLoading(false);
    }
  }, [request, setRows, setLoading]);
  useScreenRefresh(load);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <>
      <input
        aria-label="Filter"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <p>{loading ? "Loading rows" : rows.join(",")}</p>
      <button onClick={() => void load()}>Refresh</button>
    </>
  );
}
const Page = withScreenCache("reports", Directory, "Directory.rows");
function setup() {
  window.history.replaceState(null, "", route);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return { client, wrapper: createCacheTestWrapper(client) };
}

it("reuses read data and filters through the real route fallback without an additional fresh request", async () => {
  const fetcher = vi.fn(async () => Response.json({ rows: ["Existing"] }));
  vi.stubGlobal("fetch", fetcher);
  const { client, wrapper } = setup();
  const view = render(<Page />, { wrapper });
  await screen.findByText("Existing");
  fireEvent.change(screen.getByLabelText("Filter"), {
    target: { value: "retained" },
  });
  view.unmount();
  render(
    <CachedRouteContent route={route} fallback={<p>Route skeleton</p>} />,
    { wrapper },
  );
  expect(screen.getByText("Existing")).toBeTruthy();
  expect(screen.getByLabelText("Filter")).toHaveValue("retained");
  expect(screen.queryByText("Route skeleton")).toBeNull();
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  expect(
    client.getQueryData(["page-route", scopeKey(testScope), route]),
  ).toBeTruthy();
});

it("keeps existing rows visible while stale data refreshes and deduplicates two readers", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ rows: ["Existing"] }));
  vi.stubGlobal("fetch", fetcher);
  const { client, wrapper } = setup();
  const first = render(<Page />, { wrapper });
  await screen.findByText("Existing");
  first.unmount();
  await client.invalidateQueries({
    predicate: (q) => q.queryKey[0] === "application",
    refetchType: "none",
  });
  let complete!: (r: Response) => void;
  fetcher.mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        complete = resolve;
      }),
  );
  render(
    <>
      <Page />
      <Page />
    </>,
    { wrapper },
  );
  expect(screen.getAllByText("Existing")).toHaveLength(2);
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  await act(async () => {
    complete(Response.json({ rows: ["Updated"] }));
  });
  await screen.findAllByText("Updated");
  expect(screen.queryByText("Loading rows")).toBeNull();
});

it("forces an explicit refresh even while the response cache is fresh", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ rows: ["Existing"] }))
    .mockResolvedValueOnce(Response.json({ rows: ["Refreshed"] }));
  vi.stubGlobal("fetch", fetcher);
  const { wrapper } = setup();
  render(<Page />, { wrapper });
  await screen.findByText("Existing");
  fireEvent.click(screen.getByText("Refresh"));
  await screen.findByText("Refreshed");
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("clears read snapshots on a rejected response and cannot replay restricted rows", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ rows: ["Restricted"] }))
    .mockResolvedValueOnce(Response.json({ error: "Denied" }, { status: 403 }));
  vi.stubGlobal("fetch", fetcher);
  const { client, wrapper } = setup();
  const view = render(<Page />, { wrapper });
  await screen.findByText("Restricted");
  fireEvent.click(screen.getByText("Refresh"));
  await waitFor(() => expect(screen.queryByText("Restricted")).toBeNull());
  view.unmount();
  render(
    <CachedRouteContent route={route} fallback={<p>Route skeleton</p>} />,
    { wrapper },
  );
  expect(screen.getByText("Route skeleton")).toBeTruthy();
  expect(
    client.getQueryData(
      applicationQueryKey(
        testScope,
        "reports",
        `screen:${route}:state:Directory.rows`,
      ),
    ),
  ).toBeUndefined();
});

it("never stores a late state update after unmount", async () => {
  let finish!: (r: Response) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>((r) => {
          finish = r;
        }),
    ),
  );
  const { client, wrapper } = setup();
  const view = render(<Page />, { wrapper });
  view.unmount();
  await act(async () => finish(Response.json({ rows: ["Late"] })));
  await new Promise((r) => setTimeout(r, 10));
  expect(
    client.getQueryData(
      applicationQueryKey(
        testScope,
        "reports",
        `screen:${route}:state:Directory.rows`,
      ),
    ),
  ).toBeUndefined();
});

it("keeps security pages and writes out of the response cache", async () => {
  const fetcher = vi.fn(async () => Response.json({ rows: ["Current"] }));
  vi.stubGlobal("fetch", fetcher);
  const { client, wrapper } = setup();
  window.history.replaceState(null, "", "/admin_recruiter/settings/roles");
  const first = render(<Page />, { wrapper });
  await screen.findByText("Current");
  first.unmount();
  render(<Page />, { wrapper });
  await screen.findByText("Current");
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(
    client.getQueryData([
      "page-route",
      scopeKey(testScope),
      "/admin_recruiter/settings/roles",
    ]),
  ).toBeUndefined();
});

it("observes only successful same-origin writes and leaves read-only search POSTs alone", async () => {
  const fetcher = vi.fn(async () => Response.json({ ok: true }));
  vi.stubGlobal("fetch", fetcher);
  const invalidate = vi.fn(async () => {});
  const stop = observeScreenMutations(invalidate);
  try {
    await window.fetch("/api/admin/jobs/one", { method: "PATCH" });
    await window.fetch("/api/search-workers", { method: "POST" });
    await window.fetch("/api/admin/jobs");
    await window.fetch("/api/admin/reports/team-productivity/sessions", {
      method: "POST",
    });
    await window.fetch("https://example.com/api/admin/jobs", {
      method: "POST",
    });
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith("jobs", "/api/admin/jobs/one");
  } finally {
    stop();
  }
  expect(screenResourceForApi("/api/v1/timesheets/one/approve")).toBe(
    "timesheets",
  );
});

it("returns a committed write without waiting for unrelated cache refetches", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ saved: true })));
  let finish!: () => void;
  const refresh = new Promise<void>((resolve) => { finish = resolve; });
  const invalidate = vi.fn(() => refresh);
  const stop = observeScreenMutations(invalidate);
  try {
    const response = await window.fetch("/api/admin/jobs/one", { method: "PATCH" });
    expect(response.ok).toBe(true);
    expect(await response.json()).toEqual({ saved: true });
    expect(invalidate).toHaveBeenCalledWith("jobs", "/api/admin/jobs/one");
  } finally {
    finish();
    stop();
  }
});

it.each(["rejects", "throws"])("preserves a committed write when cache refresh %s", async (failure) => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ saved: true })));
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  const invalidate = vi.fn(() => {
    if (failure === "throws") throw new Error("refresh unavailable");
    return Promise.reject(new Error("refresh unavailable"));
  });
  const stop = observeScreenMutations(invalidate);
  try {
    const response = await window.fetch("/api/admin/jobs/one", { method: "PATCH" });
    expect(await response.json()).toEqual({ saved: true });
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(warning).toHaveBeenCalledWith("[cache] Background refresh failed after a successful write.");
  } finally {
    stop();
    warning.mockRestore();
  }
});

it("ignores a mapped response whose loader predates a successful mutation", async () => {
  const { invalidateApplicationResources } =
    await import("./application-query");
  let write!: (value: string[]) => void;
  function Race() {
    const [rows, setRows] = useScreenState<string[]>("Race.rows", [], true);
    useEffect(() => {
      write = setRows;
    }, [setRows]);
    return <p>{rows.join(",")}</p>;
  }
  const RacePage = withScreenCache("reports", Race, "Race.rows");
  const { client, wrapper } = setup();
  render(<RacePage />, { wrapper });
  const old = write;
  await act(async () => {
    await invalidateApplicationResources(client, testScope, "reports", false);
  });
  act(() => {
    write(["New"]);
    old(["Old"]);
  });
  expect(screen.getByText("New")).toBeTruthy();
  expect(screen.queryByText("Old")).toBeNull();
});

it("retains mounted read state even with immediate garbage collection", async () => {
  const fetcher = vi.fn(async () => Response.json({ rows: ["Visible"] }));
  vi.stubGlobal("fetch", fetcher);
  window.history.replaceState(null, "", route);
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: 0, retry: false } },
  });
  render(<Page />, { wrapper: createCacheTestWrapper(client) });
  await screen.findByText("Visible");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  expect(screen.getByText("Visible")).toBeTruthy();
});

it("accepts newer server seed on the real page without replaying older captured props", async () => {
  function Seeded({ rows }: { rows: string[] }) {
    const [items] = useScreenState("Seeded.rows", rows, true, true);
    return <p>{items.join(",")}</p>;
  }
  const SeededPage = withScreenCache("reports", Seeded, "Seeded.rows");
  const { wrapper } = setup();
  const first = render(<SeededPage rows={["Old seed"]} />, { wrapper });
  await screen.findByText("Old seed");
  first.unmount();
  const next = render(<SeededPage rows={["New seed"]} />, { wrapper });
  await screen.findByText("New seed");
  next.unmount();
  render(<CachedRouteContent route={route} fallback={<p>Loading route</p>} />, {
    wrapper,
  });
  expect(screen.getByText("New seed")).toBeTruthy();
});

it("does not drop UI input when a read-generation invalidation has just occurred", async () => {
  const { invalidateApplicationResources } =
    await import("./application-query");
  let change!: (value: string) => void;
  function Filter() {
    const [value, setValue] = useScreenState("Filter.value", "");
    useEffect(() => {
      change = setValue;
    }, [setValue]);
    return <p>{value || "Empty filter"}</p>;
  }
  const FilterPage = withScreenCache("reports", Filter, null);
  const { client, wrapper } = setup();
  render(<FilterPage />, { wrapper });
  const prior = change;
  await act(async () => {
    await invalidateApplicationResources(client, testScope, "reports", false);
    prior("Typed filter");
  });
  expect(screen.getByText("Typed filter")).toBeTruthy();
});
