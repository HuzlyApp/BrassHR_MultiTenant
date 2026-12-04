import { beforeEach, describe, expect, it, vi } from "vitest";
import { dispatchNotifications, quietInTimezone } from "./dispatch";
import { createDefaultNotificationSettings } from "./settings-catalog";
let settings = createDefaultNotificationSettings();
let kind = "push";
let inactive = false;
let role = "admin";
let gone = false;
const push = vi.fn(),
  email = vi.fn(),
  updates: Record<string, unknown>[] = [],
  filters: unknown[][] = [];
function database() {
  const job = {
    id: "job",
    tenant_id: "tenant",
    user_id: "user",
    notification_id: kind === "push" ? "notice" : null,
    channel: kind,
    dedupe_key: "key",
    attempts: 1,
    created_at: "2026-12-02T13:00:00Z",
  };
  const db = {
    rpc: vi.fn(async (name: string) => ({
      data: name === "claim_notification_delivery_jobs" ? [job] : 0,
      error: null,
    })),
    from: (table: string) => {
      let many = false;
      const data = () =>
        table === "notification_preferences"
          ? { settings, digest_frequency: "daily" }
          : table === "users"
            ? {
                id: "user",
                email: "test@example.com",
                tenant_id: "tenant",
                is_active: !inactive,
                role,
              }
            : table === "user_roles"
              ? null
              : table === "account_settings"
                ? { timezone: "America/New_York" }
                : table === "notification_push_subscriptions"
                  ? [
                      {
                        id: "sub",
                        endpoint: "https://fcm.googleapis.com/test",
                        keys: { auth: "a", p256dh: "b" },
                      },
                    ]
                  : table === "notifications"
                    ? many
                      ? [
                          {
                            id: "notice",
                            type: "new_application",
                            title: "New application",
                            body: "Private information",
                          },
                        ]
                      : {
                          id: "notice",
                          type: "new_application",
                          title: "New application",
                          body: "Private information",
                          link: "/admin_recruiter/applications",
                          is_read: false,
                        }
                    : null;
      const result = () => ({ data: data(), error: null });
      const q = {
        select: () => q,
        eq: (...args: unknown[]) => {
          filters.push([table, ...args]);
          return q;
        },
        gte: () => q,
        lt: () => q,
        order: () => {
          many = true;
          return q;
        },
        limit: () => q,
        update: (patch: Record<string, unknown>) => {
          updates.push(patch);
          return q;
        },
        delete: () => {
          gone = true;
          return q;
        },
        maybeSingle: async () => result(),
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve(result()).then(resolve),
      };
      return q;
    },
  };
  return db;
}
beforeEach(() => {
  settings = createDefaultNotificationSettings();
  kind = "push";
  inactive = false;
  role = "admin";
  gone = false;
  updates.length = 0;
  filters.length = 0;
  vi.clearAllMocks();
  push.mockResolvedValue({});
  email.mockResolvedValue({});
});
const run = () =>
  dispatchNotifications(database() as never, {
    now: new Date("2026-12-02T15:00Z"),
    providers: { push, email },
  });
describe("durable notification delivery", () => {
  it("sends generic push content and scopes all notice/subscription queries", async () => {
    expect((await run()).sent).toBe(1);
    expect(push).toHaveBeenCalledOnce();
    const payload = JSON.parse(push.mock.calls[0][1]);
    expect(payload.body).not.toContain("Private");
    expect(payload.tag).toBe("notice");
    for (const table of [
      "notifications",
      "notification_push_subscriptions",
      "notification_preferences",
      "notification_delivery_jobs",
    ]) {
      expect(filters).toContainEqual([table, "tenant_id", "tenant"]);
      expect(filters).toContainEqual([table, "user_id", "user"]);
    }
    expect(updates.at(-1)).toMatchObject({ status: "sent" });
  });
  it.each(["master", "event", "category", "inactive", "role"])(
    "honors revoked %s delivery",
    async (reason) => {
      if (reason === "master") settings.pushEnabled = false;
      if (reason === "event") settings.push.events.new_application = false;
      if (reason === "category")
        settings.push.categoriesEnabled.recruitment = false;
      if (reason === "inactive") inactive = true;
      if (reason === "role") role = "worker";
      expect((await run()).skipped).toBe(1);
      expect(push).not.toHaveBeenCalled();
    },
  );
  it("defers during account quiet hours without consuming a retry", async () => {
    settings.quietHoursEnabled = true;
    settings.quietHoursFrom = "09:00";
    settings.quietHoursTo = "11:00";
    expect((await run()).deferred).toBe(1);
    expect(push).not.toHaveBeenCalled();
    expect(updates.at(-1)).toMatchObject({ status: "pending", attempts: 0 });
  });
  it("removes expired subscriptions", async () => {
    push.mockRejectedValue({ statusCode: 410 });
    expect((await run()).skipped).toBe(1);
    expect(gone).toBe(true);
  });
  it("retries transient provider failures", async () => {
    push.mockRejectedValue(new Error("temporary failure"));
    expect((await run()).failed).toBe(1);
    expect(updates.at(-1)).toMatchObject({
      status: "pending",
      locked_at: null,
    });
  });
  it("sends a digest with a stable idempotency key and no private body", async () => {
    kind = "digest";
    expect((await run()).sent).toBe(1);
    expect(email).toHaveBeenCalledWith(
      "test@example.com",
      "Your BrassHR notification summary",
      expect.stringContaining("New application"),
      "notification-digest/job",
    );
    expect(email.mock.calls[0][2]).not.toContain("Private");
  });
  it("does not send digests after opt-out", async () => {
    kind = "digest";
    settings.emailDigest = false;
    expect((await run()).skipped).toBe(1);
    expect(email).not.toHaveBeenCalled();
  });
  it("uses account timezone including overnight boundaries", () => {
    settings.quietHoursEnabled = true;
    expect(
      quietInTimezone(
        settings,
        "America/New_York",
        new Date("2026-12-02T04:00Z"),
      ),
    ).toBe(true);
    expect(
      quietInTimezone(settings, "Asia/Manila", new Date("2026-12-02T04:00Z")),
    ).toBe(false);
  });
});
