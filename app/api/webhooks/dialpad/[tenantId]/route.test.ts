import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import jwt from "jsonwebtoken";

const config = vi.hoisted(() => vi.fn());
const save = vi.hoisted(() => vi.fn());
const after = vi.hoisted(() => vi.fn());
const transcript = vi.hoisted(() => vi.fn());
vi.mock("next/server", async () => ({ ...await vi.importActual("next/server"), after }));
vi.mock("@/lib/dialpad/config", () => ({ dialpadConfig: config }));
vi.mock("@/lib/dialpad/events", async () => ({ ...await vi.importActual("@/lib/dialpad/events"), saveDialpadEvent: save }));
vi.mock("@/lib/dialpad/client", async () => ({ ...await vi.importActual("@/lib/dialpad/client"), getDialpadTranscript: transcript }));

const context = { params: Promise.resolve({ tenantId: "tenant-a" }) };
function request(payload: Record<string, unknown>, secret = "secret") {
  return new NextRequest("http://localhost/api/webhooks/dialpad/tenant-a", {
    method: "POST", body: jwt.sign(payload, secret, { algorithm: "HS256" }),
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  config.mockReturnValue({ apiKey: "key-a", webhookSecret: "secret" });
  save.mockResolvedValue(undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("signed Dialpad webhook", () => {
  it("rejects signatures for another tenant without saving", async () => {
    const { POST } = await import("./route");
    const response = await POST(request({ call_id: "11", state: "hangup" }, "other-tenant-secret"), context);
    expect(response.status).toBe(401);
    expect(save).not.toHaveBeenCalled();
  });
  it("persists an AI event using only the configured URL tenant", async () => {
    const { POST } = await import("./route");
    const response = await POST(request({ call_id: "11", state: "recap_summary", recap_summary: "Call summary", tenant_id: "untrusted" }), context);
    expect(response.status).toBe(200);
    expect(save).toHaveBeenCalledWith("tenant-a", expect.objectContaining({ external_id: "11", kind: "call" }));
  });
  it("returns a retryable error when storage fails", async () => {
    save.mockRejectedValue(new Error("DB unavailable"));
    const { POST } = await import("./route");
    const response = await POST(request({ call_id: "11", state: "hangup" }), context);
    expect(response.status).toBe(503);
  });
  it("acknowledges durable transcription events before background retrieval", async () => {
    const { POST } = await import("./route");
    const response = await POST(request({ call_id: "11", state: "call_transcription" }), context);
    expect(response.status).toBe(200);
    expect(save).toHaveBeenCalledTimes(1);
    expect(transcript).not.toHaveBeenCalled();
    transcript.mockResolvedValue({ call_id: "11", lines: [{ name: "Alex", content: "Hello" }] });
    await after.mock.calls[0][0]();
    expect(transcript).toHaveBeenCalledWith("key-a", "11");
    expect(save).toHaveBeenLastCalledWith("tenant-a", expect.objectContaining({ kind: "transcript", external_id: "11" }));
  });
});
