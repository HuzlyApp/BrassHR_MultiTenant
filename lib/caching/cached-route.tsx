"use client";

import {
  createElement,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useSyncExternalStore,
  type ComponentType,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiQueryError, ApplicationScopeContext } from "./application-query";
import { applicationQueryKey, scopeKey } from "./policy";

export const CachedRouteReplayContext = createContext(false);

type CachedRoute = { resource: string; url: string; View: ComponentType };

/** Remember the renderer and exact read key, never a second copy of its data. */
export function useRememberCachedRoute(
  resource: string,
  url: string,
  View: ComponentType,
) {
  const replaying = useContext(CachedRouteReplayContext);
  const client = useQueryClient();
  const scope = useContext(ApplicationScopeContext);
  const identity = scope ? scopeKey(scope) : null;
  useEffect(() => {
    if (!identity || replaying) return;
    const route = window.location.pathname + window.location.search;
    client.setQueryData<CachedRoute>(["page-route", identity, route], {
      resource,
      url,
      View,
    });
  }, [client, identity, resource, url, View, replaying]);
}

/** A route may suspend on the server while its access-scoped data is already usable. */
export function CachedRouteContent({
  route,
  fallback,
}: {
  route: string;
  fallback: React.ReactNode;
}) {
  const client = useQueryClient();
  const scope = useContext(ApplicationScopeContext);
  const identity = scope ? scopeKey(scope) : null;
  const subscribe = useCallback(
    (notify: () => void) => client.getQueryCache().subscribe(notify),
    [client],
  );
  const readRoute = useCallback(
    () =>
      identity
        ? client.getQueryData<CachedRoute>(["page-route", identity, route])
        : undefined,
    [client, identity, route],
  );
  const entry = useSyncExternalStore(subscribe, readRoute, () => undefined);
  const readData = useCallback(
    () =>
      scope && entry
        ? client.getQueryState(
            applicationQueryKey(scope, entry.resource, entry.url),
          )
        : undefined,
    [client, scope, entry],
  );
  const state = useSyncExternalStore(subscribe, readData, () => undefined);
  const denied =
    state?.error instanceof ApiQueryError &&
    [401, 403, 404, 410].includes(state.error.status);
  return entry && state?.data !== undefined && !denied ? (
    <CachedRouteReplayContext.Provider value={true}>
      {createElement(entry.View)}
    </CachedRouteReplayContext.Provider>
  ) : (
    fallback
  );
}
