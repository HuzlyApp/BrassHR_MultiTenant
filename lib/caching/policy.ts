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
  clients: [
    "clients",
    "facilities",
    "assignments",
    "scheduling",
    "dashboard",
    "reports",
  ],
  facilities: [
    "facilities",
    "clients",
    "assignments",
    "scheduling",
    "dashboard",
    "reports",
  ],
  jobs: [
    "jobs",
    "candidates",
    "assignments",
    "workflows",
    "dashboard",
    "reports",
  ],
  candidates: [
    "candidates",
    "workers",
    "assignments",
    "scheduling",
    "dashboard",
    "reports",
  ],
  workers: [
    "workers",
    "candidates",
    "facilities",
    "assignments",
    "scheduling",
    "attendance",
    "timesheets",
    "dashboard",
    "reports",
  ],
  scheduling: [
    "scheduling",
    "assignments",
    "attendance",
    "timesheets",
    "dashboard",
    "clients",
    "facilities",
    "reports",
  ],
  communications: ["communications"],
  assignments: [
    "assignments",
    "workers",
    "facilities",
    "scheduling",
    "dashboard",
    "reports",
  ],
  attendance: ["attendance", "timesheets", "dashboard", "reports"],
  timesheets: ["timesheets", "attendance", "dashboard", "reports"],
  workflows: ["workflows", "jobs", "candidates", "templates"],
  templates: ["templates", "workflows", "settings"],
  support: ["support", "communications", "settings"],
  reports: ["reports"],
  settings: [
    "settings",
    "workflows",
    "templates",
    "support",
    "dashboard",
    "reports",
  ],
};
