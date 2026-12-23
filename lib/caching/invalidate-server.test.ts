import { expect, it, vi } from "vitest";
const invalidate = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/lib/cache", () => ({
  invalidateTenantCache: invalidate,
  buildCacheKey: vi.fn(),
}));
import { invalidateCandidateKpiCache } from "@/lib/workers/candidate-kpi-cache";

it("invalidates candidate metrics and related dashboards only for the resolved tenant", async () => {
  await invalidateCandidateKpiCache("tenant-a");
  expect(invalidate.mock.calls).toEqual(
    expect.arrayContaining([
      ["candidate_kpi", "tenant-a"],
      ["dashboard_overview_v2", "tenant-a"],
      ["dashboard_analytics", "tenant-a"],
    ]),
  );
  expect(invalidate.mock.calls).toHaveLength(3);
});
