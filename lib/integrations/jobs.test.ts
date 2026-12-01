import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("@/lib/jobs/service", () => ({ saveJobRequisition: mocks.save }));
import { createInboundJob } from "./jobs";
const body = { source_type: "Internal", title: "Nurse", employment_type: "W2", profession: "RN", shift_type: "Full-time", industry_key: "healthcare" };
beforeEach(() => { mocks.save.mockReset().mockImplementation(async (_sb, _tenant, _actor, _input, options) => ({ job: { id: "job", status: options.publish ? "open" : "draft" } })); });
describe("BUG-497 API job publishing", () => {
  it.each([undefined, "open", "published", "draft"])("honors status %s with publication validation", async status => {
    const result = await createInboundJob({} as never, { tenantId: "tenant", actorUserId: "staff", body: { ...body, status } });
    expect(result.status).toBe(status === "draft" ? "draft" : "open");
    expect(mocks.save).toHaveBeenCalledWith(expect.anything(), "tenant", "staff", expect.objectContaining({ shiftType: "Full-time", industryKey: "healthcare" }), expect.objectContaining({ publish: status !== "draft", enforceServiceArea: true }));
  });
  it("rejects an invalid status instead of silently saving a draft", async () => {
    await expect(createInboundJob({} as never, { tenantId: "tenant", actorUserId: "staff", body: { ...body, status: "typo" } })).rejects.toThrow("status must be");
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("publishes an existing API draft on retry without creating another job", async () => {
    const query = { select: () => query, eq: () => query, order: () => query, limit: () => query,
      maybeSingle: async () => ({ data: { id: "draft-job", status: "draft", title: "Nurse" }, error: null }) };
    const result = await createInboundJob({ from: () => query } as never, { tenantId: "tenant", actorUserId: "staff", body: { ...body, external_req_id: "req-1" } });
    expect(mocks.save).toHaveBeenCalledWith(expect.anything(), "tenant", "staff", expect.anything(), expect.objectContaining({ publish: true, jobId: "draft-job", enforceServiceArea: true }));
    expect(result.created).toBe(false);
  });
});
