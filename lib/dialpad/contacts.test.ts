import { beforeEach, describe, expect, it, vi } from "vitest";
import { attachDialpadPeople, eventPhones, linkDialpadPerson, searchDialpadPeople } from "./contacts";

const query = vi.hoisted(() => ({ select: vi.fn(), eq: vi.fn(), in: vi.fn(), or: vi.fn(), order: vi.fn(), limit: vi.fn(), maybeSingle: vi.fn(), single: vi.fn(), upsert: vi.fn() }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ from: () => query }) }));
beforeEach(() => {
  vi.clearAllMocks();
  for (const method of ["select", "eq", "or", "order"] as const) query[method].mockReturnValue(query);
});

describe("Dialpad person links", () => {
  it("links transcript and content-free SMS status events to their saved conversation", async () => {
    query.in.mockResolvedValue({ data: [{ phone: "+14155550199", person_id: "person-a" }], error: null });
    const events = await attachDialpadPeople("tenant-a", [
      { kind: "call", external_id: "1", payload: { external_number: "+14155550199" } },
      { kind: "transcript", external_id: "1", payload: { lines: [] } },
      { kind: "sms", external_id: "2", payload: { direction: "inbound", from_number: "+14155550199" } },
      { kind: "sms", external_id: "2", payload: { message_status: "delivered" } },
      { kind: "sms", external_id: "1", payload: { direction: "inbound", from_number: "+14155550222" } },
    ]);
    expect(events.slice(0, 4).map((event) => event.person_ids)).toEqual(Array(4).fill(["person-a"]));
    expect(events[4].person_ids).toEqual([]);
    expect(query.eq).toHaveBeenCalledWith("tenant_id", "tenant-a");
  });
  it("matches the external SMS participant rather than the company sender", () => {
    expect(eventPhones({ kind: "sms", external_id: "2", payload: { direction: "outbound", from_number: "+14155550000", to_number: ["4155550199"] } })).toEqual(["+14155550199"]);
  });
  it("validates tenant ownership before saving a link", async () => {
    query.maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(linkDialpadPerson("tenant-a", "person-b")).rejects.toThrow("not found");
    expect(query.eq).toHaveBeenCalledWith("tenant_id", "tenant-a");
    expect(query.upsert).not.toHaveBeenCalled();
  });
  it("does not reassign a shared phone number", async () => {
    query.maybeSingle.mockResolvedValue({ data: { id: "person-a", phone: "4155550199" }, error: null });
    query.upsert.mockResolvedValue({ error: null });
    query.single.mockResolvedValue({ data: { person_id: "person-b" }, error: null });
    await expect(linkDialpadPerson("tenant-a", "person-a")).rejects.toThrow("already linked");
    expect(query.upsert).toHaveBeenCalledWith({ tenant_id: "tenant-a", person_id: "person-a", phone: "+14155550199" }, { onConflict: "tenant_id,phone", ignoreDuplicates: true });
  });
  it("searches the canonical applicant/worker directory within the tenant", async () => {
    query.limit.mockResolvedValue({ data: [{ id: "a", first_name: "Alex", last_name: "Smith", converted_worker_type: "w2" }], error: null });
    expect(await searchDialpadPeople("tenant-a", "Alex")).toMatchObject([{ id: "a", name: "Alex Smith", type: "Worker" }]);
    expect(query.eq).toHaveBeenCalledWith("tenant_id", "tenant-a");
  });
});
