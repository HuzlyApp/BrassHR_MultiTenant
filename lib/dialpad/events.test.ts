import { describe, expect, it, afterEach, vi } from "vitest";
import jwt from "jsonwebtoken";
import { dialpadConfig } from "./config";
import { dialpadEvent, verifyDialpadEvent, saveDialpadEvent } from "./events";

const upsert = vi.hoisted(() => vi.fn().mockResolvedValue({ error: null }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ from: () => ({ upsert }) }) }));

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe("Dialpad tenant config", () => {
  it("never shares the old global key with an unmapped tenant", () => {
    vi.stubEnv("BRASSHR_DIALPAD_API", "legacy-secret");
    vi.stubEnv("BRASSHR_DIALPAD_TENANTS", JSON.stringify({ "tenant-a": { apiKey: "a", webhookSecret: "s" } }));
    expect(dialpadConfig("tenant-a")?.apiKey).toBe("a");
    expect(dialpadConfig("tenant-b")).toBeNull();
  });
  it("fails closed on malformed config", () => {
    vi.stubEnv("BRASSHR_DIALPAD_TENANTS", "invalid");
    expect(dialpadConfig("tenant-a")).toBeNull();
  });
});

describe("Dialpad events", () => {
  it("verifies signatures before accepting event data and preserves int64 IDs", () => {
    const raw = '{"call_id":9223372036854775807,"state":"recap_summary","recap_summary":"Talked"}';
    const token = jwt.sign(Buffer.from(raw), "tenant-a-secret", { algorithm: "HS256" });
    expect(dialpadEvent(verifyDialpadEvent(token, "tenant-a-secret"))).toMatchObject({
      kind: "call", external_id: "9223372036854775807", payload: { recap_summary: "Talked" },
    });
    expect(() => verifyDialpadEvent(token, "tenant-b-secret")).toThrow();
    expect(() => verifyDialpadEvent(jwt.sign({ id: "1" }, "secret", { algorithm: "HS384" }), "secret")).toThrow();
  });
  it("accepts SMS and rejects malformed events", () => {
    expect(dialpadEvent({ id: "11", direction: "inbound" })?.kind).toBe("sms");
    expect(dialpadEvent({ call_id: "11" })).toBeNull();
    expect(dialpadEvent({ id: "11", direction: "unknown" })).toBeNull();
  });
  it("deduplicates deliveries within a tenant and keeps different AI states", async () => {
    const event = { kind: "call" as const, external_id: "11", payload: { state: "recap_summary", recap_summary: "Talked" } };
    await saveDialpadEvent("tenant-a", event);
    await saveDialpadEvent("tenant-a", event);
    await saveDialpadEvent("tenant-a", { ...event, payload: { state: "hangup", recap_summary: "Talked" } });
    expect(upsert.mock.calls[0][0].event_hash).toBe(upsert.mock.calls[1][0].event_hash);
    expect(upsert.mock.calls[0][0].event_hash).not.toBe(upsert.mock.calls[2][0].event_hash);
    expect(upsert.mock.calls[0]).toEqual([expect.objectContaining({ tenant_id: "tenant-a" }), { onConflict: "tenant_id,event_hash", ignoreDuplicates: true }]);
  });
});
