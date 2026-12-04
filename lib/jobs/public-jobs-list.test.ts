import { describe, expect, it, vi } from "vitest";
import { listPublicJobs, serializePublicJobRecord } from "@/lib/jobs/service";

function createListClient() {
  const eqCalls: Array<[string, unknown]> = [];
  const inCalls: Array<[string, unknown]> = [];
  const notCalls: Array<[string, string, unknown]> = [];
  const neqCalls: Array<[string, unknown]> = [];
  const orCalls: string[] = [];
  const orderCalls: Array<[string, Record<string, unknown>?]> = [];
  const builder: Record<string, unknown> = {};
  Object.assign(builder, {
    select: vi.fn(() => builder),
    eq: vi.fn((column: string, value: unknown) => {
      eqCalls.push([column, value]);
      return builder;
    }),
    in: vi.fn((column: string, value: unknown) => {
      inCalls.push([column, value]);
      return builder;
    }),
    not: vi.fn((column: string, operator: string, value: unknown) => {
      notCalls.push([column, operator, value]);
      return builder;
    }),
    neq: vi.fn((column: string, value: unknown) => {
      neqCalls.push([column, value]);
      return builder;
    }),
    or: vi.fn((filters: string) => {
      orCalls.push(filters);
      return builder;
    }),
    order: vi.fn((column: string, options?: Record<string, unknown>) => {
      orderCalls.push([column, options]);
      return builder;
    }),
    range: vi.fn(() => builder),
    ilike: vi.fn(() => builder),
    then: (onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) =>
      Promise.resolve({ data: [], error: null, count: 0 }).then(onFulfilled, onRejected),
  });
  return {
    eqCalls,
    inCalls,
    notCalls,
    neqCalls,
    orCalls,
    orderCalls,
    builder,
    client: { from: vi.fn(() => builder) },
  };
}

describe("listPublicJobs", () => {
  it("only lists open jobs for the requested tenant", async () => {
    const { client, eqCalls, inCalls, builder } = createListClient();
    await listPublicJobs(client as never, "tenant-zipstaff", { query: "RN" });
    expect(client.from).toHaveBeenCalledWith("job_requisitions");
    expect(eqCalls).toContainEqual(["tenant_id", "tenant-zipstaff"]);
    expect(inCalls).toContainEqual(["status", ["open", "published"]]);
    expect(String((builder.select as ReturnType<typeof vi.fn>).mock.calls[0]?.[0])).toContain(
      "public_description"
    );
  });

  it("requires a public job token and matches workplace via location_type, schedule, or location text", async () => {
    const { client, notCalls, neqCalls, orCalls } = createListClient();
    await listPublicJobs(client as never, "tenant-zipstaff", { locationType: "Remote, Hybrid" });
    expect(notCalls).toContainEqual(["public_job_token", "is", null]);
    expect(neqCalls).not.toContainEqual(["public_job_token", ""]);
    expect(orCalls.some((filters) => filters.includes('location_type.eq."Remote, Hybrid"'))).toBe(
      true
    );
    expect(
      orCalls.some((filters) =>
        filters.includes('and(location_type.is.null,schedule.eq."Remote, Hybrid")')
      )
    ).toBe(true);
    expect(
      orCalls.some((filters) =>
        filters.includes('and(location_type.is.null,location.ilike."%Remote, Hybrid%")')
      )
    ).toBe(true);
  });

  it.each(["Remote", "Hybrid"])("includes legacy combined postings under %s", async (locationType) => {
    const { client, orCalls } = createListClient();
    await listPublicJobs(client as never, "tenant-zipstaff", { locationType });
    expect(orCalls.some((filter) => filter.includes('location_type.in.("Remote, Hybrid","Hybrid, Remote")'))).toBe(true);
  });
  it("orders by latest activity for Most recent", async () => {
    const { client, orderCalls } = createListClient();
    await listPublicJobs(client as never, "tenant-zipstaff");
    expect(orderCalls[0]?.[0]).toBe("updated_at");
    expect(orderCalls[0]?.[1]).toMatchObject({ ascending: false });
    expect(orderCalls[1]?.[0]).toBe("published_at");
  });

  it("applies multi-tag keyword search and location workplace matching", async () => {
    const { client, orCalls } = createListClient();
    await listPublicJobs(client as never, "tenant-zipstaff", {
      query: "Oracle DBA,Remote",
      location: "remote",
      employmentType: "W2",
    });
    expect(orCalls.some((filters) => filters.includes('public_title.ilike."%Oracle DBA%"'))).toBe(
      true
    );
    expect(orCalls.some((filters) => filters.includes('public_title.ilike."%Remote%"'))).toBe(true);
    expect(orCalls.some((filters) => filters.includes('location_type.eq."Remote"'))).toBe(true);
  });

  it("strips internal IDs and MSP-private fields while decoding description HTML entities (BUG-522)", () => {
    const serialized = serializePublicJobRecord({
      id: "internal-uuid-1",
      tenant_id: "tenant-uuid-1",
      workflow_id: "wf-uuid-1",
      profession_id: "prof-uuid-1",
      specialty_id: "spec-uuid-1",
      source_type: "MSP",
      placement_type: "Recruit_and_Release",
      eor_type: "MSP",
      msp_name: "Private MSP Client",
      source_job_title: "Senior ICU RN (MSP Title)",
      public_job_token: "pub-token-1",
      public_title: "Opaque Internal Title",
      public_description: "<p>Care &amp; support&nbsp;with patient&rsquo;s recovery &mdash; Night shift</p>",
      employment_type: "Contract",
    });

    expect(serialized).not.toHaveProperty("id");
    expect(serialized).not.toHaveProperty("tenant_id");
    expect(serialized).not.toHaveProperty("workflow_id");
    expect(serialized).not.toHaveProperty("profession_id");
    expect(serialized).not.toHaveProperty("specialty_id");
    expect(serialized).not.toHaveProperty("source_type");
    expect(serialized).not.toHaveProperty("placement_type");
    expect(serialized).not.toHaveProperty("eor_type");
    expect(serialized).not.toHaveProperty("msp_name");
    expect(serialized).not.toHaveProperty("source_job_title");
    expect(serialized.public_title).toBe("Senior ICU RN (MSP Title)");
    expect(serialized.can_apply).toBe(true);
    expect(serialized.public_description).toBe("<p>Care & support with patient’s recovery — Night shift</p>");
  });
});
