import { describe, expect, it, vi } from "vitest";
import { recordOfferDelivery, wasApplicationOfferSent } from "./offer-delivery";

const scope = { tenantId: "tenant-a", workerId: "worker-a", applicationId: "application-a" };
function database(data: unknown = { id: scope.applicationId }, error: unknown = null) {
  const filters: unknown[][] = [];
  const query = { select: vi.fn(() => query), update: vi.fn(() => query),
    eq: vi.fn((...args: unknown[]) => { filters.push(args); return query; }),
    maybeSingle: vi.fn(async () => ({ data, error })) };
  const from = vi.fn(() => query);
  return { db: { from } as never, from, query, filters };
}
describe("offer delivery release", () => {
  it("never releases a skipped or failed email", async () => {
    const { db, from } = database();
    await recordOfferDelivery(db, scope, false);
    expect(from).not.toHaveBeenCalled();
  });
  it("records provider success only for the owning tenant, worker and application", async () => {
    const { db, query, filters } = database();
    await recordOfferDelivery(db, scope, true);
    expect(query.update).toHaveBeenCalledWith({ offer_sent_at: expect.any(String) });
    expect(filters).toEqual([["tenant_id", scope.tenantId], ["worker_id", scope.workerId], ["id", scope.applicationId]]);
  });
  it.each([null, { offer_sent_at: null }])("does not accept an application without delivery evidence", async data => {
    expect(await wasApplicationOfferSent(database(data).db, scope)).toBe(false);
  });
  it("accepts stored delivery evidence under the same complete application scope", async () => {
    const { db, filters } = database({ offer_sent_at: "2026-12-01T00:00:00Z" });
    expect(await wasApplicationOfferSent(db, scope)).toBe(true);
    expect(filters).toEqual([["tenant_id", scope.tenantId], ["worker_id", scope.workerId], ["id", scope.applicationId]]);
  });
  it("does not treat database failure as delivery", async () => {
    const failure = new Error("Unavailable");
    await expect(wasApplicationOfferSent(database(null, failure).db, scope)).rejects.toThrow(failure);
    await expect(recordOfferDelivery(database(null, failure).db, scope, true)).rejects.toThrow(failure);
  });
  it("reports a delivery recording failure when the scoped application is missing", async () => {
    await expect(recordOfferDelivery(database(null).db, scope, true)).rejects.toThrow("delivery could not be saved");
  });
});
