import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { createDefaultNotificationSettings } from "@/lib/notifications/settings-catalog";
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  tenant: vi.fn(),
  service: vi.fn(),
  from: vi.fn(),
  upsert: vi.fn(),
  eq: vi.fn(),
  result: { data: null as unknown, error: null as unknown },
}));
vi.mock("@/lib/auth/api-session", () => ({
  requireStaffApiSession: mocks.auth,
}));
vi.mock("@/lib/email-templates/resolve-effective-tenant", () => ({
  resolveEffectiveAdminTenantId: mocks.tenant,
}));
vi.mock("@/lib/supabase/service-role", () => ({
  createServiceRoleClient: mocks.service,
}));
import { GET, PUT } from "./route";
const req = (data: unknown) =>
  new Request("http://localhost/api/admin/notification-settings", {
    method: "PUT",
    body: JSON.stringify(data),
  });
beforeEach(() => {
  vi.clearAllMocks();
  mocks.result = { data: null, error: null };
  mocks.auth.mockResolvedValue({ userId: "user", authUser: { id: "user" } });
  mocks.tenant.mockResolvedValue("tenant");
  mocks.service.mockReturnValue({ from: mocks.from });
  const query = {
    select: () => query,
    eq: mocks.eq,
    maybeSingle: async () => mocks.result,
    upsert: mocks.upsert,
  };
  mocks.eq.mockReturnValue(query);
  mocks.from.mockReturnValue(query);
  mocks.upsert.mockResolvedValue({ error: null });
});
describe("notification settings API", () => {
  it("loads defaults with validated tenant and current user filters", async () => {
    const response = await GET(
      new Request("http://localhost/api/admin/notification-settings"),
    );
    expect(await response.json()).toMatchObject({
      settings: createDefaultNotificationSettings(),
    });
    expect(mocks.from).toHaveBeenCalledWith("notification_preferences");
    expect(mocks.eq).toHaveBeenCalledWith("tenant_id", "tenant");
    expect(mocks.eq).toHaveBeenCalledWith("user_id", "user");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });
  it("stores all fields with server-owned identity", async () => {
    const settings = createDefaultNotificationSettings();
    expect((await PUT(req(settings))).status).toBe(200);
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        tenant_id: "tenant",
        user_id: "user",
        settings,
      }),
      { onConflict: "tenant_id,user_id" },
    );
  });
  it.each([
    null,
    {},
    { ...createDefaultNotificationSettings(), user_id: "victim" },
    { ...createDefaultNotificationSettings(), tenant_id: "other" },
    { ...createDefaultNotificationSettings(), pushEnabled: "false" },
    { ...createDefaultNotificationSettings(), quietHoursFrom: "garbage" },
    {
      ...createDefaultNotificationSettings(),
      quietHoursEnabled: true,
      quietHoursFrom: "07:00",
      quietHoursTo: "07:00",
    },
  ])("rejects malformed or identity-overriding payload %#", async (payload) => {
    expect((await PUT(req(payload))).status).toBe(400);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
  it("rejects invalid JSON", async () => {
    expect(
      (await PUT(new Request("http://localhost", { method: "PUT", body: "{" })))
        .status,
    ).toBe(400);
  });
  it.each(["GET", "PUT"])("denies unauthenticated %s", async (method) => {
    mocks.auth.mockResolvedValue(
      NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    );
    expect(
      (
        await (method === "PUT"
          ? PUT(req(createDefaultNotificationSettings()))
          : GET(new Request("http://localhost")))
      ).status,
    ).toBe(401);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("denies an unresolved tenant", async () => {
    mocks.tenant.mockResolvedValue(null);
    expect((await PUT(req(createDefaultNotificationSettings()))).status).toBe(
      403,
    );
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("surfaces storage failures", async () => {
    mocks.upsert.mockResolvedValue({ error: { message: "offline" } });
    expect((await PUT(req(createDefaultNotificationSettings()))).status).toBe(
      500,
    );
    mocks.result.error = { message: "offline" };
    expect((await GET(new Request("http://localhost"))).status).toBe(500);
  });
});
