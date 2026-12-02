// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useDesktopNotifications } from "./use-desktop-notifications";
import { createDefaultNotificationSettings } from "./settings-catalog";
vi.mock("@/lib/staff-auth-headers", () => ({
  staffFetchInit: async () => ({}),
}));
let settings = createDefaultNotificationSettings();
let alerts: {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string;
}[] = [];
let scope = "tenant";
const banner = vi.fn();
let permission = "granted";
beforeEach(() => {
  settings = createDefaultNotificationSettings();
  alerts = [];
  scope = "tenant";
  permission = "granted";
  vi.clearAllMocks();
  class BrowserNotification {
    static get permission() {
      return permission;
    }
    constructor(title: string, options: unknown) {
      banner(title, options);
    }
  }
  vi.stubGlobal("Notification", BrowserNotification);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      json: async () => ({ settings, alerts, userId: "user", tenantId: scope }),
    })),
  );
});
afterEach(() => vi.unstubAllGlobals());
async function tick() {
  await act(async () => {
    window.dispatchEvent(new Event("notification-settings-updated"));
  });
}
const alert = (id: string, type = "new_application") => ({
  id,
  type,
  title: "Application received",
  body: "Candidate applied",
  link: "/admin_recruiter/applications",
});
it("ignores initial history, displays new alerts and deduplicates subsequent polls", async () => {
  alerts = [alert("old")];
  renderHook(() => useDesktopNotifications("user", "tenant"));
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  await tick();
  expect(banner).not.toHaveBeenCalled();
  alerts = [alert("new"), alert("old")];
  await tick();
  expect(banner).toHaveBeenCalledWith(
    "Application received",
    expect.objectContaining({ tag: "new", body: "Candidate applied" }),
  );
  await tick();
  expect(banner).toHaveBeenCalledOnce();
});
it.each(["event", "category", "master", "desktop", "quiet"])(
  "honors the %s setting",
  async (disabled) => {
    renderHook(() => useDesktopNotifications("user", "tenant"));
    await tick();
    if (disabled === "event") settings.push.events.new_application = false;
    if (disabled === "category")
      settings.push.categoriesEnabled.recruitment = false;
    if (disabled === "master") settings.pushEnabled = false;
    if (disabled === "desktop") settings.desktopPush = false;
    if (disabled === "quiet") {
      settings.quietHoursEnabled = true;
      settings.quietHoursFrom = "00:00";
      settings.quietHoursTo = "23:00";
      vi.spyOn(Date.prototype, "getHours").mockReturnValue(12);
    }
    alerts = [alert("new")];
    await tick();
    expect(banner).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  },
);
it("keeps critical security banners during quiet hours", async () => {
  renderHook(() => useDesktopNotifications("user", "tenant"));
  await tick();
  settings.quietHoursEnabled = true;
  settings.quietHoursFrom = "00:00";
  settings.quietHoursTo = "23:00";
  vi.spyOn(Date.prototype, "getHours").mockReturnValue(12);
  alerts = [alert("security", "security_alert")];
  await tick();
  expect(banner).toHaveBeenCalledOnce();
  vi.restoreAllMocks();
});
it("does not poll without browser permission", async () => {
  permission = "denied";
  renderHook(() => useDesktopNotifications("user", "tenant"));
  await tick();
  expect(fetch).not.toHaveBeenCalled();
});
it("does not display alerts from another tenant", async () => {
  renderHook(() => useDesktopNotifications("user", "tenant"));
  await tick();
  scope = "other";
  alerts = [alert("other")];
  await tick();
  expect(banner).not.toHaveBeenCalled();
});
it("cleans up on unmount", async () => {
  const hook = renderHook(() => useDesktopNotifications("user", "tenant"));
  await tick();
  hook.unmount();
  vi.mocked(fetch).mockClear();
  await tick();
  expect(fetch).not.toHaveBeenCalled();
});
