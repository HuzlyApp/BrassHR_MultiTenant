import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("@/lib/jobs/service", () => ({ saveJobRequisition: mocks.save }));
import { createInboundJob } from "./jobs";
const body = { source_type: "Internal", title: "Nurse", employment_type: "W2", profession: "RN", shift_type: "Full-time", industry_key: "healthcare" };
beforeEach(() => { mocks.save.mockReset().mockImplementation(async (_sb, _tenant, _actor, _input, options) => ({ job: { id: "job", status: options.publish ? "open" : "draft" } })); });
describe("BUG-497 / BUG-518 API job publishing", () => {
  it.each([
    { status: undefined, expected: "draft", publish: false },
    { status: "draft", expected: "draft", publish: false },
    { status: "open", expected: "open", publish: true },
    { status: "published", expected: "open", publish: true },
  ] as const)("honors status $status (omitted defaults to draft)", async ({ status, expected, publish }) => {
    const result = await createInboundJob({} as never, {
      tenantId: "tenant",
      actorUserId: "staff",
      body: { ...body, status },
    });
    expect(result.status).toBe(expected);
    expect(mocks.save).toHaveBeenCalledWith(
      expect.anything(),
      "tenant",
      "staff",
      expect.objectContaining({ shiftType: "Full-time", industryKey: "healthcare" }),
      expect.objectContaining({ publish, enforceServiceArea: true })
    );
  });
  it("rejects an invalid status instead of silently saving a draft", async () => {
    await expect(createInboundJob({} as never, { tenantId: "tenant", actorUserId: "staff", body: { ...body, status: "typo" } })).rejects.toThrow("status must be");
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("publishes an existing API draft on retry with status open without creating another job", async () => {
    const query = { select: () => query, eq: () => query, order: () => query, limit: () => query,
      maybeSingle: async () => ({ data: { id: "draft-job", status: "draft", title: "Nurse" }, error: null }) };
    const result = await createInboundJob({ from: () => query } as never, {
      tenantId: "tenant",
      actorUserId: "staff",
      body: { ...body, external_req_id: "req-1", status: "open" },
    });
    expect(mocks.save).toHaveBeenCalledWith(expect.anything(), "tenant", "staff", expect.anything(), expect.objectContaining({ publish: true, jobId: "draft-job", enforceServiceArea: true }));
    expect(result.created).toBe(false);
  });
  it("BUG-518 creates the documented minimal MSP body as a draft without publish fields", async () => {
    const query = { select: () => query, eq: () => query, order: () => query, limit: () => query,
      maybeSingle: async () => ({ data: null, error: null }) };
    const result = await createInboundJob({ from: () => query } as never, { tenantId: "tenant", actorUserId: "staff", body: {
      title: "QA-TEST Nurse", employment_type: "W2", profession: "Nursing",
      external_req_id: "QA-518-minimal", location: "Charlotte, NC", placement_type: "Recruit_and_Release",
    } });
    expect(result.status).toBe("draft");
    expect(mocks.save).toHaveBeenCalledWith(expect.anything(), "tenant", "staff",
      expect.objectContaining({ sourceType: "MSP", placementType: "Recruit_and_Release" }),
      expect.objectContaining({ publish: false, enforceServiceArea: true }));
  });
  it("BUG-518 keeps a complete body in draft unless publication is explicit", async () => {
    const result = await createInboundJob({} as never, { tenantId: "tenant", actorUserId: "staff", body: {
      ...body, description: "Provide nursing care", compensation_type: "Hourly", pay_rate: 35,
    } });
    expect(result.status).toBe("draft");
  });
  it("BUG-518 retries a draft without publishing or saving it again when status is omitted", async () => {
    const query = { select: () => query, eq: () => query, order: () => query, limit: () => query,
      maybeSingle: async () => ({ data: { id: "draft-job", status: "draft", title: "Nurse" }, error: null }) };
    await expect(createInboundJob({ from: () => query } as never, { tenantId: "tenant", actorUserId: "staff", body: { ...body, external_req_id: "req-1" } })).resolves.toMatchObject({ id: "draft-job", status: "draft", created: false });
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
