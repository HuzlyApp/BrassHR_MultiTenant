"use client";

import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type SetStateAction,
} from "react";
import {
  QueryClientContext,
  QueryObserver,
  type QueryClient,
} from "@tanstack/react-query";
import { ApplicationScopeContext } from "./application-query";
import { applicationQueryKey, CLIENT_CACHE_POLICY, scopeKey } from "./policy";
import {
  CachedRouteReplayContext,
  useRememberCachedRoute,
} from "./cached-route";
import { usePageScroll } from "./use-page-scroll";
import { isFreshScreen } from "./screen-cache-policy";

type Screen = { route: string; resource: string; primary: string | null };
const ScreenContext = createContext<Screen | null>(null);
const seenResources = new WeakMap<QueryClient, Set<string>>();
export function hasScreenResource(client: QueryClient, resource: string) {
  return seenResources.get(client)?.has(resource) ?? false;
}

/** The route renderer and legacy state use the same tab-only, access-scoped QueryClient. */
export function withScreenCache<P extends object>(
  resource: string,
  View: ComponentType<P>,
  primary: string | null,
) {
  function CachedScreen(props: P) {
    const parent = useContext(ScreenContext);
    const route =
      typeof window === "undefined"
        ? ""
        : window.location.pathname + window.location.search;
    const screen = useMemo(
      () => parent ?? { resource, primary, route },
      [parent, route],
    );
    const client = useContext(QueryClientContext);
    const scope = useContext(ApplicationScopeContext);
    const identity =
      scope && !isFreshScreen(screen.route) ? scopeKey(scope) : null;
    const subscribeDenied = useCallback(
      (notify: () => void) =>
        client?.getQueryCache().subscribe(notify) ?? (() => {}),
      [client],
    );
    const readDenied = useCallback(
      () =>
        client && identity
          ? Boolean(
              client.getQueryData(["screen-denied", identity, screen.resource]),
            )
          : false,
      [client, identity, screen],
    );
    const denied = useSyncExternalStore(
      subscribeDenied,
      readDenied,
      () => false,
    );
    const Replay = useMemo(
      () =>
        function ReplayScreen() {
          return createElement(CachedScreen, props);
        },
      [props],
    );
    useEffect(() => {
      if (!client || !identity) return;
      let resources = seenResources.get(client);
      if (!resources) {
        resources = new Set();
        seenResources.set(client, resources);
      }
      resources.add(resource);
      if (primary === null)
        client.setQueryData(
          ["application", identity, resource, `screen:${screen.route}`],
          (previous) => previous ?? { ready: true, static: true },
        );
    }, [client, identity, screen]);
    // Kept in a separate child so existing standalone component tests need no provider.
    const content = (
      <ScreenContext.Provider value={screen}>
        {createElement(View, props)}
      </ScreenContext.Provider>
    );
    if (denied)
      return (
        <p role="alert">
          This page is no longer available. Refresh to check your access.
        </p>
      );
    return client && scope && identity && !parent ? (
      <RememberScreen screen={screen} View={Replay}>
        {content}
      </RememberScreen>
    ) : (
      content
    );
  }
  CachedScreen.displayName = `Cached(${View.displayName || View.name || resource})`;
  return CachedScreen;
}
function RememberScreen({
  screen,
  View,
  children,
}: {
  screen: Screen;
  View: ComponentType;
  children: React.ReactNode;
}) {
  useRememberCachedRoute(screen.resource, `screen:${screen.route}`, View);
  usePageScroll(true);
  return children;
}

/** Preserve only audited read results and UI selectors; never form secrets or mutation state. */
export function useScreenState<T>(
  name: string,
  initial: T | (() => T),
  data = false,
  seeded = false,
): [T, (next: SetStateAction<T>) => void] {
  const client = useContext(QueryClientContext);
  const scope = useContext(ApplicationScopeContext);
  const screen = useContext(ScreenContext);
  const identity = scope ? scopeKey(scope) : null;
  const [local, setLocal] = useState(initial);
  const [initialValue] = useState(() => local);
  const seedApplied = useRef(false);
  const replaying = useContext(CachedRouteReplayContext);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const key = JSON.stringify([
    data ? "application" : "page-state",
    identity,
    screen?.resource,
    `screen:${screen?.route}:state:${name}`,
  ]);
  const enabled = Boolean(
    client && identity && screen && !isFreshScreen(screen.route),
  );
  const subscribe = useCallback(
    (notify: () => void) =>
      enabled ? client!.getQueryCache().subscribe(notify) : () => {},
    [client, enabled],
  );
  const read = () =>
    enabled ? client!.getQueryData<T>(JSON.parse(key)) : undefined;
  const generationKey = JSON.stringify([
    "screen-generation",
    identity,
    screen?.resource,
  ]);
  const readGeneration = useCallback(
    () =>
      enabled
        ? (client!.getQueryData<number>(JSON.parse(generationKey)) ?? 0)
        : 0,
    [client, enabled, generationKey],
  );
  const generation = useSyncExternalStore(subscribe, readGeneration, () => 0);
  const readDenied = useCallback(
    () =>
      enabled && data
        ? Boolean(
            client!.getQueryData(["screen-denied", identity, screen!.resource]),
          )
        : false,
    [client, enabled, data, identity, screen],
  );
  const denied = useSyncExternalStore(subscribe, readDenied, () => false);
  const cached = useSyncExternalStore(subscribe, read, () => undefined);
  useEffect(() => {
    if (!enabled) return;
    const observer = new QueryObserver(client!, {
      queryKey: JSON.parse(key),
      enabled: false,
    });
    const unsubscribe = observer.subscribe(() => {});
    return () => {
      unsubscribe();
      observer.destroy();
    };
  }, [client, enabled, key]);
  const set = useCallback(
    (next: SetStateAction<T>) => {
      if (
        !mounted.current ||
        (data && enabled && generation !== readGeneration())
      )
        return;
      if (!enabled) {
        setLocal(next);
        return;
      }
      const denied = client!.getQueryData([
        "screen-denied",
        identity,
        screen!.resource,
      ]);
      if (data && denied) return;
      const saved = client!.setQueryData<T>(JSON.parse(key), (previous) =>
        typeof next === "function"
          ? (next as (p: T) => T)(
              previous === undefined ? initialValue : previous,
            )
          : next,
      );
      if (
        data &&
        (name === screen!.primary ||
          screen!.primary === null ||
          screen!.primary === "*")
      )
        if (saved !== null && saved !== undefined) {
          client!.setQueryData(
            [
              "application",
              identity,
              screen!.resource,
              `screen:${screen!.route}`,
            ],
            { ready: true },
          );
        } else if (name === screen!.primary) {
          client!.removeQueries({
            queryKey: [
              "application",
              identity,
              screen!.resource,
              `screen:${screen!.route}`,
            ],
            exact: true,
          });
        }
    },
    [
      client,
      enabled,
      identity,
      key,
      screen,
      data,
      name,
      setLocal,
      generation,
      readGeneration,
      initialValue,
    ],
  );
  useEffect(() => {
    if (
      enabled &&
      data &&
      seeded &&
      !seedApplied.current &&
      !replaying &&
      !denied
    ) {
      seedApplied.current = true;
      set(local);
    }
  }, [client, enabled, key, data, seeded, set, local, replaying, denied]);
  return [
    enabled
      ? denied
        ? initialValue
        : cached === undefined
          ? local
          : cached
      : local,
    set,
  ];
}

export function useScreenLoading(
  initial: boolean,
  primary?: string,
): [boolean, (next: SetStateAction<boolean>) => void] {
  const [loading, setLoading] = useState(initial);
  const client = useContext(QueryClientContext);
  const scope = useContext(ApplicationScopeContext);
  const screen = useContext(ScreenContext);
  const identity = scope ? scopeKey(scope) : null;
  const subscribe = useCallback(
    (notify: () => void) =>
      client?.getQueryCache().subscribe(notify) ?? (() => {}),
    [client],
  );
  const read = useCallback(
    () =>
      client && identity && screen
        ? client.getQueryData([
            "application",
            identity,
            screen.resource,
            primary
              ? `screen:${screen.route}:state:${primary}`
              : `screen:${screen.route}`,
          ])
        : undefined,
    [client, identity, screen, primary],
  );
  const ready = useSyncExternalStore(subscribe, read, () => undefined);
  return [loading && !ready, setLoading];
}

type CachedResponse = {
  body: string;
  status: number;
  headers: [string, string][];
};
class UncachedResponse {
  constructor(public response: Response) {}
}
const FRESH_ONLY =
  /\/(?:access|account|auth|roles|permissions|billing|integrations|api-keys|signing|credentials|export|download|upload|drafts)(?:\/|\?|$)|\.(?:pdf|csv|xlsx)(?:\?|$)/i;

/** Opt-in JSON GET transport; writes and freshness-critical reads always reach the server. */
export function useScreenFetch() {
  const client = useContext(QueryClientContext);
  const scope = useContext(ApplicationScopeContext);
  const screen = useContext(ScreenContext);
  const identity = scope ? scopeKey(scope) : null;
  const visited = useRef(new Set<string>());
  return useCallback(
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      const target = new URL(url, window.location.origin);
      const method = (
        init?.method ?? (input instanceof Request ? input.method : "GET")
      ).toUpperCase();
      if (
        !client ||
        !scope ||
        !screen ||
        isFreshScreen(screen.route) ||
        method !== "GET" ||
        input instanceof Request ||
        target.origin !== window.location.origin ||
        !target.pathname.startsWith("/api/") ||
        FRESH_ONLY.test(target.pathname + target.search)
      )
        return fetch(input, init);
      const path = target.pathname + target.search;
      const key = applicationQueryKey(scope, screen.resource, {
        transport: "screen-response",
        path,
      });
      const force =
        visited.current.has(path) ||
        !!client.getQueryData(["screen-denied", identity, screen.resource]);
      visited.current.add(path);
      const pending = client.fetchQuery<CachedResponse>({
        ...CLIENT_CACHE_POLICY,
        staleTime:
          force ||
          ["scheduling", "attendance", "timesheets"].includes(screen.resource)
            ? 0
            : CLIENT_CACHE_POLICY.staleTime,
        queryKey: key,
        retry: false,
        queryFn: async ({ signal }) => {
          const timeoutMs = process.env.NODE_ENV === "production" ? 30000 : 60000;
          const response = await fetch(input, {
            ...init,
            signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
            cache: "no-store",
          });
          if (
            !response.ok ||
            !response.headers.get("content-type")?.includes("application/json")
          ) {
            if ([401, 403, 404, 410].includes(response.status)) {
              client.setQueryData(
                ["screen-denied", identity, screen.resource],
                true,
              );
              client.removeQueries({
                predicate: (q) =>
                  q.queryKey[0] === "application" &&
                  q.queryKey[1] === identity &&
                  q.queryKey[2] === screen.resource &&
                  typeof q.queryKey[3] === "string" &&
                  q.queryKey[3].startsWith("screen:"),
              });
            }
            throw new UncachedResponse(response);
          }
          client.removeQueries({
            queryKey: ["screen-denied", identity, screen.resource],
            exact: true,
          });
          return {
            body: await response.text(),
            status: response.status,
            headers: [...response.headers.entries()],
          };
        },
      });
      const result = pending
        .then(
          (value) =>
            new Response(value.body, {
              status: value.status,
              headers: value.headers,
            }),
        )
        .catch((error) => {
          if (error instanceof UncachedResponse) return error.response;
          throw error;
        });
      if (!init?.signal) return result;
      const signal = init.signal;
      if (signal.aborted) throw signal.reason;
      return new Promise<Response>((resolve, reject) => {
        const abort = () =>
          reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
        signal.addEventListener("abort", abort, { once: true });
        result.then(
          (value) => {
            signal.removeEventListener("abort", abort);
            resolve(value);
          },
          (error) => {
            signal.removeEventListener("abort", abort);
            reject(error);
          },
        );
      });
    },
    [client, scope, screen, identity],
  );
}

/** Existing loaders retain their mappings and event handlers; refresh without discarding saved rows. */
export function useScreenRefresh(loader: () => unknown) {
  const latest = useRef(loader);
  useEffect(() => {
    latest.current = loader;
  }, [loader]);
  const screen = useContext(ScreenContext);
  const client = useContext(QueryClientContext);
  const scope = useContext(ApplicationScopeContext);
  const identity = scope ? scopeKey(scope) : null;
  useEffect(() => {
    if (!screen) return;
    const refresh = () => {
      if (document.visibilityState === "visible")
        Promise.resolve()
          .then(() => latest.current())
          .catch(() => {});
    };
    let scheduled: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = client?.getQueryCache().subscribe((event) => {
      const key = event.query.queryKey;
      if (
        event.type === "updated" &&
        event.action.type === "invalidate" &&
        key[0] === "application" &&
        key[1] === identity &&
        key[2] === screen.resource &&
        typeof key[3] === "object" &&
        key[3] &&
        "transport" in key[3]
      ) {
        if (scheduled) clearTimeout(scheduled);
        scheduled = setTimeout(refresh, 25);
      }
    });
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => {
      unsubscribe?.();
      if (scheduled) clearTimeout(scheduled);
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [screen, client, identity]);
}
