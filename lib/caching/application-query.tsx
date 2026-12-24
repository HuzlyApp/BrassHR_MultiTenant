"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type SetStateAction,
} from "react";
import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import {
  applicationQueryKey,
  CACHE_DEPENDENCIES,
  CLIENT_CACHE_POLICY,
  scopeKey,
  type CacheScope,
} from "./policy";
import {
  staffAccessQueryKey,
  staffAccessRevision,
  type StaffAccessRecord,
} from "@/lib/admin/staff-access-cache";
import { recordClientCacheLookup, recordClientRequest } from "./client-metrics";
import {
  clearStaffListSessionCache,
  invalidateStaffListCache,
} from "@/lib/lists/staff-list-session-cache";
import { invalidateStaffDetailCache } from "@/lib/admin/staff-detail-fetch-cache";
import { RESOURCE_INVALIDATED_EVENT } from "./invalidation-events";
import { observeScreenMutations } from "./screen-cache-policy";

export const ApplicationScopeContext = createContext<CacheScope | null>(null);
const ScopeContext = ApplicationScopeContext;
const activeScopes = new WeakMap<QueryClient, string | null>();
const invalidationSources = new WeakMap<QueryClient, string>();
function invalidationSource(client: QueryClient): string {
  let source = invalidationSources.get(client);
  if (!source) {
    source = crypto.randomUUID();
    invalidationSources.set(client, source);
  }
  return source;
}

export function ApplicationCacheScope({
  scope: initialScope,
  children,
}: {
  scope: CacheScope | null;
  children: ReactNode;
}) {
  const client = useQueryClient();
  const subscribe = useCallback(
    (notify: () => void) => client.getQueryCache().subscribe(notify),
    [client],
  );
  const readRevision = useCallback(() => {
    const access = initialScope
      ? client.getQueryData<StaffAccessRecord>(
          staffAccessQueryKey(initialScope.tenantId),
        )
      : undefined;
    return access
      ? staffAccessRevision(access)
      : (initialScope?.accessRevision ?? "");
  }, [client, initialScope]);
  const revision = useSyncExternalStore(
    subscribe,
    readRevision,
    () => initialScope?.accessRevision ?? "",
  );
  const scope = useMemo(
    () => (initialScope ? { ...initialScope, accessRevision: revision } : null),
    [initialScope, revision],
  );
  const identity = scope ? scopeKey(scope) : null;
  const [renderIdentity, setRenderIdentity] = useState(
    () => activeScopes.get(client) ?? identity,
  );
  useLayoutEffect(() => {
    const previous = activeScopes.get(client);
    activeScopes.set(client, identity);
    if (previous && previous !== identity) {
      // Clear before mounting the next page, including legacy list/detail caches
      // whose keys do not yet carry the permission revision.
      client.removeQueries({
        predicate: (query) =>
          [
            "application",
            "page-state",
            "page-scroll",
            "page-route",
            "screen-denied",
            "screen-generation",
          ].includes(String(query.queryKey[0])) &&
          query.queryKey[1] === previous,
      });
      clearStaffListSessionCache();
      // Legacy keys lack an access partition. Keep the live access record while
      // resetting their data on a security-scope change.
      void client.resetQueries({
        predicate: (query) =>
          ![
            "application",
            "page-state",
            "page-scroll",
            "page-route",
            "screen-denied",
            "screen-generation",
            "staff-access",
          ].includes(String(query.queryKey[0])),
      });
    }
    if (renderIdentity !== identity) setRenderIdentity(identity);
  }, [client, identity, renderIdentity]);
  useEffect(() => {
    if (!scope) return;
    const onInvalidation = (event: Event) => {
      const resource = (event as CustomEvent<{ resource?: unknown }>).detail
        ?.resource;
      if (typeof resource === "string")
        void invalidateApplicationResources(client, scope, resource);
    };
    window.addEventListener(RESOURCE_INVALIDATED_EVENT, onInvalidation);
    return () =>
      window.removeEventListener(RESOURCE_INVALIDATED_EVENT, onInvalidation);
  }, [client, scope]);
  useEffect(() => {
    if (!scope || !identity || typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("brasshr-cache-invalidation-v1");
    channel.onmessage = (event: MessageEvent) => {
      const message = event.data;
      if (
        message?.source === invalidationSource(client) ||
        message?.scope !== identity ||
        typeof message?.resource !== "string"
      )
        return;
      void invalidateApplicationResources(
        client,
        scope,
        message.resource,
        false,
      );
    };
    return () => channel.close();
  }, [client, identity, scope]);
  useEffect(() => {
    if (!scope) return;
    return observeScreenMutations(async (resource, path) => {
      await invalidateApplicationResources(client, scope, resource);
      if (/roles|permissions|team-members|user-management/.test(path)) {
        await client.invalidateQueries({ queryKey: ["staff-access"] });
      }
    });
  }, [client, scope]);
  // A scope change resets component-local state too; query keys cannot cross scopes.
  return (
    <ScopeContext.Provider key={identity ?? "disabled"} value={scope}>
      {renderIdentity === identity ? children : null}
    </ScopeContext.Provider>
  );
}

export class ApiQueryError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function fetchQueryJson<T>(
  url: string,
  signal: AbortSignal,
  init?: RequestInit,
): Promise<T> {
  const started = performance.now();
  let failed = true;
  try {
    const response = await fetch(url, {
      ...init,
      cache: "no-store",
      credentials: "include",
      signal,
    });
    const payload = await response.json();
    if (!response.ok)
      throw new ApiQueryError(
        payload?.error || `Request failed (${response.status})`,
        response.status,
      );
    failed = false;
    return payload as T;
  } finally {
    recordClientRequest(performance.now() - started, failed);
  }
}

export function applicationQueryOptions<T>(
  scope: CacheScope,
  resource: string,
  url: string,
) {
  return {
    ...CLIENT_CACHE_POLICY,
    queryKey: applicationQueryKey(scope, resource, url),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      fetchQueryJson<T>(url, signal),
    retry: (count: number, error: Error) =>
      !(error instanceof ApiQueryError && error.status < 500) && count < 1,
  };
}

export function useApplicationQuery<T>(
  resource: string,
  url: string,
  enabled = true,
  read?: (signal: AbortSignal) => Promise<T>,
  initialData?: T,
) {
  const scope = useContext(ScopeContext);
  const query = useQuery<T, Error>({
    ...CLIENT_CACHE_POLICY,
    ...(scope
      ? applicationQueryOptions<T>(scope, resource, url)
      : {
          queryKey: ["application-disabled", resource, url],
          queryFn: async (): Promise<T> => {
            throw new ApiQueryError("A validated cache scope is required", 401);
          },
          retry: false,
        }),
    ...(scope && read
      ? { queryFn: ({ signal }: { signal: AbortSignal }) => read(signal) }
      : {}),
    initialData: scope ? initialData : undefined,
    enabled: Boolean(scope) && enabled,
    // Reflect other users' changes while a view remains open, with no hidden-tab polling.
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
  const unusable =
    query.error instanceof ApiQueryError &&
    [401, 403, 404, 410].includes(query.error.status);
  const lookup = JSON.stringify([scope, resource, url, enabled]);
  const lastLookup = useRef<string | null>(null);
  useEffect(() => {
    if (!scope || !enabled || lastLookup.current === lookup) return;
    lastLookup.current = lookup;
    recordClientCacheLookup(query.data !== undefined && !unusable);
  }, [scope, enabled, lookup, query.data, unusable]);
  return {
    ...query,
    data: !scope || unusable ? undefined : query.data,
    isLoading: Boolean(scope) && enabled && query.isLoading,
  };
}

export async function invalidateApplicationResources(
  client: QueryClient,
  scope: CacheScope,
  resource: string,
  broadcast = true,
) {
  const resources = Object.hasOwn(CACHE_DEPENDENCIES, resource)
    ? CACHE_DEPENDENCIES[resource]
    : [resource];
  // Existing lists/details share the mutation lifecycle without migrating their UI.
  for (const name of resources) {
    if (name === "candidates" || name === "jobs")
      invalidateStaffListCache(name, false);
  }
  if (resources.includes("candidates") || resources.includes("workers")) {
    invalidateStaffDetailCache("/api/admin/candidates/");
    invalidateStaffDetailCache("/api/admin/worker-profile");
  }
  if (resources.includes("jobs"))
    invalidateStaffDetailCache("/api/admin/jobs/");
  // Legacy mapped read-state setters capture this fence before starting a request.
  for (const name of resources) {
    client.setQueryData<number>(
      ["screen-generation", scopeKey(scope), name],
      (previous) => (previous ?? 0) + 1,
    );
  }
  // Cancel first: an old GET must not repopulate the cache after a mutation.
  await Promise.all(
    resources.map((name) =>
      client.cancelQueries({
        queryKey: applicationQueryKey(scope, name).slice(0, 3),
      }),
    ),
  );
  await Promise.all(
    resources.map((name) =>
      client.invalidateQueries({
        queryKey: applicationQueryKey(scope, name).slice(0, 3),
      }),
    ),
  );
  if (broadcast && typeof BroadcastChannel !== "undefined") {
    const channel = new BroadcastChannel("brasshr-cache-invalidation-v1");
    channel.postMessage({
      scope: scopeKey(scope),
      resource,
      source: invalidationSource(client),
    });
    channel.close();
  }
}

export function useInvalidateApplicationResource(resource: string) {
  const client = useQueryClient();
  const scope = useContext(ScopeContext);
  return useCallback(
    () =>
      scope
        ? invalidateApplicationResources(client, scope, resource)
        : Promise.resolve(),
    [client, scope, resource],
  );
}

/** Call on link hover/focus or a likely next-page action; shares the normal query flight. */
export function usePrefetchApplicationResource(resource: string) {
  const client = useQueryClient();
  const scope = useContext(ScopeContext);
  return useCallback(
    (url: string) => {
      if (!scope) return;
      const connection = (
        navigator as Navigator & {
          connection?: { saveData?: boolean; effectiveType?: string };
        }
      ).connection;
      if (connection?.saveData || connection?.effectiveType?.includes("2g"))
        return;
      const target = new URL(url, window.location.origin);
      if (
        target.origin !== window.location.origin ||
        !target.pathname.startsWith("/api/")
      )
        return;
      void client.prefetchQuery(applicationQueryOptions(scope, resource, url));
    },
    [client, scope, resource],
  );
}

/** Store only UI state here. Query GC bounds retention and auth cleanup clears it. */
export function useCachedPageState<T>(
  name: string,
  initial: T,
): [T, (next: SetStateAction<T>) => void] {
  const client = useQueryClient();
  const scope = useContext(ScopeContext);
  const key = ["page-state", scope ? scopeKey(scope) : "disabled", name];
  const serializedKey = JSON.stringify(key);
  const [state, setState] = useState(() => ({
    key: serializedKey,
    value: scope ? (client.getQueryData<T>(key) ?? initial) : initial,
  }));
  let value = state.value;
  if (state.key !== serializedKey) {
    value = scope ? (client.getQueryData<T>(key) ?? initial) : initial;
    setState({ key: serializedKey, value });
  }
  useEffect(() => {
    if (scope) client.setQueryData(JSON.parse(serializedKey), value);
  }, [client, scope, serializedKey, value]);
  const setValue = useCallback(
    (next: SetStateAction<T>) =>
      setState((previous) => ({
        key: serializedKey,
        value:
          typeof next === "function"
            ? (next as (value: T) => T)(previous.value)
            : next,
      })),
    [serializedKey],
  );
  return [value, setValue];
}
