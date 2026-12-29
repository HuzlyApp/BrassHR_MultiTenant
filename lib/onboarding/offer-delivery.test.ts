import { describe, expect, it, vi } from "vitest";
import { ensureOfferReleasedForAcceptance, recordOfferDelivery, wasApplicationOfferSent } from "./offer-delivery";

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

function workflowDatabase(options: {
  offerSentAt?: string | null;
  records: Array<Record<string, unknown>>;
  offerStepStatus?: string | null;
}) {
  const updates: unknown[] = [];
  const from = vi.fn((table: string) => {
    const query: Record<string, unknown> = {};
    const result = async () => {
      if (table === "job_applications") {
        return { data: { id: scope.applicationId, offer_sent_at: options.offerSentAt ?? null }, error: null };
      }
      if (table === "applicant_workflow_instances") return { data: { id: "instance-a" }, error: null };
      if (table === "applicant_workflow_step_records") return { data: options.records, error: null };
      if (table === "worker_onboarding_progress") return { data: { id: "progress-a" }, error: null };
      if (table === "tenant_onboarding_steps") {
        return { data: [{ id: "offer-step", step_key: "custom_question_17", step_type: "custom_question", title: "Pay Rate Accepted", metadata: { workflow_step_id: "offer-acceptance" } }], error: null };
      }
      if (table === "worker_onboarding_step_progress") {
        return { data: options.offerStepStatus ? { status: options.offerStepStatus } : null, error: null };
      }
      return { data: null, error: null };
    };
    const chain = () => query;
    query.select = vi.fn(chain);
    query.update = vi.fn((payload: unknown) => {
      updates.push(payload);
      options.offerSentAt = new Date().toISOString();
      return query;
    });
    query.eq = vi.fn(chain);
    query.is = vi.fn(chain);
    query.in = vi.fn(chain);
    query.order = vi.fn(chain);
    query.limit = vi.fn(chain);
    query.maybeSingle = vi.fn(result);
    query.then = (resolve: (value: unknown) => unknown) => result().then(resolve);
    return query;
  });
  return { db: { from } as never, updates };
}

describe("ensureOfferReleasedForAcceptance", () => {
  const readyRecords = [
    { position: 13, title: "Pay and Start Date", step_type: "pay-and-start-date", snapshot_step_id: "w2-figma-19", is_required: true, status: "completed", phase: "pre_hire" },
    { position: 14, title: "Authorization e-sign", step_type: "employee-agreement", snapshot_step_id: "node-auth", is_required: true, status: "completed", phase: "pre_hire" },
    { position: 15, title: "Offer prep", step_type: "offer-prep", snapshot_step_id: "node-prep", is_required: true, status: "completed", phase: "pre_hire" },
    { position: 16, title: "Pay Rate Accepted", step_type: "offer-acceptance", snapshot_step_id: "w2-figma-20", is_required: true, status: "pending", phase: "pre_hire" },
  ];

  it("releases acceptance after recruiter offer steps even without a Send Offer click", async () => {
    const { db, updates } = workflowDatabase({ records: readyRecords, offerStepStatus: "in_progress" });
    await expect(ensureOfferReleasedForAcceptance(db, scope)).resolves.toBe(true);
    expect(updates).toEqual([{ offer_sent_at: expect.any(String) }]);
  });

  it("keeps the 409 path when Offer prep is unfinished", async () => {
    const records = readyRecords.map((record) =>
      record.step_type === "offer-prep" ? { ...record, status: "pending" } : record
    );
    const { db, updates } = workflowDatabase({ records, offerStepStatus: "in_progress" });
    await expect(ensureOfferReleasedForAcceptance(db, scope)).resolves.toBe(false);
    expect(updates).toEqual([]);
  });
});
