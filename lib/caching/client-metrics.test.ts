import { expect, it } from "vitest";
import {
  getClientCacheMetrics,
  recordClientCacheLookup,
  recordClientNavigation,
  recordClientRequest,
} from "./client-metrics";

it("records aggregate rates and durations without identifiers", () => {
  const before = getClientCacheMetrics();
  recordClientCacheLookup(true);
  recordClientCacheLookup(false);
  recordClientRequest(20, false);
  recordClientRequest(40, true);
  recordClientNavigation(10);
  const after = getClientCacheMetrics();
  expect(after.hits - before.hits).toBe(1);
  expect(after.requests - before.requests).toBe(2);
  expect(after.requestErrors - before.requestErrors).toBe(1);
  expect(after.navigationMs - before.navigationMs).toBe(10);
  expect(Object.values(after).every((value) => typeof value === "number")).toBe(
    true,
  );
});
