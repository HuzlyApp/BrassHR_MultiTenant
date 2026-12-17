import { beforeEach, describe, expect, it, vi } from "vitest";
import { createInboundJob, searchInboundJob } from "./jobs";
import { saveJobRequisition } from "@/lib/jobs/service";
import { validatePublishableJob } from "@/lib/jobs/validation";

vi.mock("@/lib/jobs/service", () => ({saveJobRequisition: vi.fn(), jobRowToInput: vi.fn((row: Record<string, unknown>) => row)}));
const body = {source_type: "Internal", employment_type: "W2", title: "QA-TEST Nurse"};
beforeEach(() => vi.resetAllMocks());

describe("inbound job validation before database writes", () => {
  it.each(["Nowhereville, ZZ", "Charlotte", "Austin, NotAState"])("rejects invalid work location %s before persistence", async (location) => {
    await expect(createInboundJob({} as never, {tenantId: "tenant-a", actorUserId: "staff-a", body: {...body, location}})).rejects.toMatchObject({code: "VALIDATION_ERROR", fieldErrors: {location: expect.any(String)}});
    expect(saveJobRequisition).not.toHaveBeenCalled();
  });
  it("enforces service-area restrictions for draft imports before any job is created", async () => {
    vi.mocked(saveJobRequisition).mockImplementation(async (_db, _tenant, _actor, _job, options) => {
      expect(options).toMatchObject({publish: false, enforceServiceArea: true});
      throw Object.assign(new Error("This work location isn't available yet"), {code: "platform_hold"});
    });
    await expect(createInboundJob({} as never, {tenantId: "tenant-a", actorUserId: "staff-a", body: {...body, status: "draft", location: "Springfield, IL"}})).rejects.toMatchObject({code: "platform_hold"});
  });
  it("accepts an identical retry after storage canonicalizes the state and MSP title", async () => {
    const calls: unknown[][] = [];
    const row = { id: "job-a", external_req_id: "QA-retry", public_title: "Source Nurse", location: "Charlotte, North Carolina", status: "draft" };
    const chain: object = new Proxy({}, { get: (_, key) => key === "then"
      ? (resolve: (value: unknown) => unknown) => Promise.resolve({ data: row, error: null }).then(resolve)
      : (...args: unknown[]) => { calls.push([key, ...args]); return chain; } });
    const db = { from: () => chain } as never;
    const retry = { status: "draft", source_type: "MSP", employment_type: "W2", placement_type: "Internal", title: "Public Nurse", source_job_title: "Source Nurse", external_req_id: "QA-retry", location: "Charlotte, NC", profession: "Nursing" };
    await expect(createInboundJob(db, { tenantId: "tenant-a", actorUserId: "staff-a", body: retry })).resolves.toMatchObject({ id: "job-a", created: false });
    expect(calls).toContainEqual(["eq", "tenant_id", "tenant-a"]);
    for (const changed of [{ location: "Raleigh, NC" }, { source_job_title: "Different Nurse" }]) {
      await expect(createInboundJob(db, { tenantId: "tenant-a", actorUserId: "staff-a", body: { ...retry, ...changed } })).rejects.toMatchObject({ code: "CONFLICT" });
    }
    expect(saveJobRequisition).not.toHaveBeenCalled();
  });
  it.each(["pay_rate", "pay_min", "pay_max", "bill_rate", "expected_hours", "number_of_positions"])("rejects negative or malformed %s", async (field) => {
    for (const value of [-1, "not-a-number", Infinity]) {
      await expect(createInboundJob({} as never, {tenantId: "tenant-a", actorUserId: "staff-a", body: {...body, [field]: value}})).rejects.toMatchObject({code: "VALIDATION_ERROR"});
    }
    expect(saveJobRequisition).not.toHaveBeenCalled();
  });
  it.each(["x".repeat(201), '<script>alert("QA")</script>', '<img src=x onerror=alert(1)>'])("rejects title rules on all title aliases", async (title) => {
    for (const key of ["title", "public_title", "source_job_title"]) {
      await expect(createInboundJob({} as never, {tenantId:"tenant-a", actorUserId:"staff-a", body:{...body,[key]:title}})).rejects.toMatchObject({code:"VALIDATION_ERROR"});
    }
    expect(saveJobRequisition).not.toHaveBeenCalled();
  });
  it("rejects an invalid UUID without a database request", async () => {
    const from = vi.fn();
    await expect(searchInboundJob({from} as never,"tenant-a",new URLSearchParams({id:"not-a-uuid"}))).rejects.toMatchObject({code:"VALIDATION_ERROR"});
    expect(from).not.toHaveBeenCalled();
  });
  it("maps all publishing fields to the shared job validator", async () => {
    vi.mocked(saveJobRequisition).mockImplementation(async (_db, _tenant, _actor, job, options) => {
      expect(options).toMatchObject({publish:true});
      expect(validatePublishableJob(job,"workflow-a")).toEqual({});
      return {job:{id:"job-a",public_title:job.publicTitle,status:"open"}} as never;
    });
    await expect(createInboundJob({} as never, {tenantId:"tenant-a",actorUserId:"staff-a",body:{...body,status:"open",profession:"Nursing",industry_key:"healthcare",description:"Nursing care",shift_type:"Full-time",compensation_type:"Hourly",pay_rate:35,rate_unit:"hourly",location:"Charlotte, NC"}})).resolves.toMatchObject({status:"open",created:true});
    expect(saveJobRequisition).toHaveBeenCalledOnce();
  });
});

describe("idempotent retries by external_req_id (BUG-505)", () => {
  function queryReturning(existingJob: Record<string, unknown> | null) {
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: existingJob, error: null }),
    };
    return { from: vi.fn(() => query) };
  }

  // Jobs are stored with location run through normalizeJobFormLocationForStorage,
  // so a prior save of "Charlotte, NC 28202" is persisted as "Charlotte, North Carolina".
  const existingJob = {
    id: "job-a",
    external_req_id: "REQ-1",
    external_requisition_id: null,
    title: null,
    public_title: "QA-TEST Nurse",
    status: "open",
    created_at: "2026-01-01T00:00:00Z",
    location: "Charlotte, North Carolina",
  };

  it("returns 200 created:false for a byte-identical retry despite stored location normalization", async () => {
    const supabase = queryReturning(existingJob);
    await expect(
      createInboundJob(supabase as never, {
        tenantId: "tenant-a",
        actorUserId: "staff-a",
        body: { ...body, external_req_id: "REQ-1", location: "Charlotte, NC 28202" },
      })
    ).resolves.toMatchObject({ id: "job-a", created: false });
    expect(saveJobRequisition).not.toHaveBeenCalled();
  });

  it("still returns CONFLICT when the retried location is genuinely different", async () => {
    const supabase = queryReturning(existingJob);
    await expect(
      createInboundJob(supabase as never, {
        tenantId: "tenant-a",
        actorUserId: "staff-a",
        body: { ...body, external_req_id: "REQ-1", location: "Miami, FL" },
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(saveJobRequisition).not.toHaveBeenCalled();
  });
});
