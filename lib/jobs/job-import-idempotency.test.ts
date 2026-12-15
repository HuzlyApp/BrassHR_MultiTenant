import { expect, it } from "vitest";
import { saveJobRequisition } from "./service";
it("returns the already imported tenant job on retry without creating another draft", async () => {
  const filters: unknown[][] = [];
  const query = { select: () => query, eq: (...args: unknown[]) => { filters.push(args); return query; }, maybeSingle: async () => ({ data: { id: "existing-job", public_title: "Cashier" }, error: null }) };
  const result = await saveJobRequisition({ from: () => query } as never, "tenant-a", "staff-a", { sourceType: "Internal", employmentType: "W2" }, { publish: false, idempotencyKey: "import-row-a" });
  expect(result.job.id).toBe("existing-job");
  expect(filters).toEqual([["tenant_id", "tenant-a"], ["idempotency_key", "import-row-a"]]);
});
