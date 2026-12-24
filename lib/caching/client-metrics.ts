/** Aggregate, tab-local measurements only. No URLs, search text, user IDs or payloads. */
const metrics = {
  hits: 0,
  misses: 0,
  requests: 0,
  requestErrors: 0,
  requestMs: 0,
  navigations: 0,
  navigationMs: 0,
};

export function recordClientCacheLookup(hit: boolean) {
  if (hit) metrics.hits++;
  else metrics.misses++;
}
export function recordClientRequest(durationMs: number, failed: boolean) {
  metrics.requests++;
  metrics.requestMs += Math.max(0, durationMs);
  if (failed) metrics.requestErrors++;
}
export function recordClientNavigation(durationMs: number) {
  metrics.navigations++;
  metrics.navigationMs += Math.max(0, durationMs);
}
export function getClientCacheMetrics() {
  return {
    ...metrics,
    hitRate: metrics.hits / Math.max(1, metrics.hits + metrics.misses),
    meanRequestMs: metrics.requestMs / Math.max(1, metrics.requests),
    meanNavigationCommitMs:
      metrics.navigationMs / Math.max(1, metrics.navigations),
  };
}
