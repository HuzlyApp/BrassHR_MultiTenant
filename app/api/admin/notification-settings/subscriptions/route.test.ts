import { beforeEach, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
const m = vi.hoisted(() => ({
  context: vi.fn(),
  upsert: vi.fn(),
  eq: vi.fn(),
}));
vi.mock("@/lib/notifications/staff-context", () => ({
  notificationContext: m.context,
}));
import { POST, DELETE } from "./route";
const subscription = {
  endpoint: "https://fcm.googleapis.com/fcm/send/test",
  expirationTime: null,
  keys: { auth: "a".repeat(22), p256dh: "b".repeat(87) },
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("VAPID_PUBLIC_KEY", "public");
  vi.stubEnv("VAPID_PRIVATE_KEY", "private");
  const q = {
    delete: () => q,
    eq: m.eq,
    then: (r: (x: unknown) => unknown) =>
      Promise.resolve({ error: null }).then(r),
  };
  m.eq.mockReturnValue(q);
  m.upsert.mockResolvedValue({ error: null });
  m.context.mockResolvedValue({
    tenantId: "tenant",
    userId: "user",
    db: { from: () => ({ ...q, upsert: m.upsert }) },
  });
});
const request = (body: unknown) =>
  new Request("http://localhost", {
    method: "POST",
    body: JSON.stringify(body),
  });
it("binds subscriptions to server-owned tenant and user", async () => {
  expect((await POST(request(subscription))).status).toBe(200);
  expect(m.upsert).toHaveBeenCalledWith(
    expect.objectContaining({ tenant_id: "tenant", user_id: "user" }),
    expect.anything(),
  );
});
it.each([
  "http://fcm.googleapis.com/test",
  "https://127.0.0.1/private",
  "https://example.com/private",
  "https://fcm.googleapis.com.evil.test/push",
  "https://user:pass@fcm.googleapis.com/test",
])("rejects unsafe provider %s", async (endpoint) => {
  expect((await POST(request({ ...subscription, endpoint }))).status).toBe(400);
  expect(m.upsert).not.toHaveBeenCalled();
});
it("rejects forged identity fields", async () => {
  expect(
    (await POST(request({ ...subscription, tenant_id: "victim" }))).status,
  ).toBe(400);
});
it("scopes unsubscribe", async () => {
  expect(
    (await DELETE(request({ endpoint: subscription.endpoint }))).status,
  ).toBe(200);
  expect(m.eq).toHaveBeenCalledWith("tenant_id", "tenant");
  expect(m.eq).toHaveBeenCalledWith("user_id", "user");
});
it("requires a staff session", async () => {
  m.context.mockResolvedValue(
    NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
  );
  expect((await POST(request(subscription))).status).toBe(401);
  expect(m.upsert).not.toHaveBeenCalled();
});
