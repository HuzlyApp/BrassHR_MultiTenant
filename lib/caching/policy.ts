/** Shared policies. Protected data stays in tab memory, never browser HTTP storage. */
export const CLIENT_CACHE_POLICY = {
  staleTime: 30_000,
  gcTime: 15 * 60_000,
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
  retry: 1,
} as const;

export type CacheScope = {
  tenantId: string;
  userId: string;
  role: string;
  /** Include module grants and any facility/access restrictions that affect results. */
  accessRevision: string;
};

export function scopeKey(scope: CacheScope): string {
  if (
    !scope.tenantId ||
    !scope.userId ||
    !scope.role ||
    !scope.accessRevision
  ) {
    throw new Error("A complete cache access scope is required");
  }
  return JSON.stringify([
    scope.tenantId,
    scope.userId,
    scope.role,
    scope.accessRevision,
  ]);
}

export function applicationQueryKey(
  scope: CacheScope,
  resource: string,
  params?: unknown,
) {
  return ["application", scopeKey(scope), resource, params ?? null] as const;
}

/** Dependencies shared by reads and mutations. Unknown resources invalidate themselves. */
export const CACHE_DEPENDENCIES: Record<string, readonly string[]> = {
  clients: ["clients", "facilities", "dashboard"],
  facilities: ["facilities", "clients", "dashboard"],
  jobs: ["jobs", "candidates", "dashboard"],
  candidates: ["candidates", "workers", "dashboard"],
  workers: ["workers", "candidates", "facilities", "dashboard"],
  scheduling: ["scheduling", "dashboard", "clients", "facilities"],
  communications: ["communications"],
  settings: ["settings"],
};
