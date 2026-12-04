// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import NotificationsSettingsPanel from "./NotificationsSettingsPanel";
import {
  NOTIFICATION_CATEGORIES,
  createDefaultNotificationSettings,
} from "@/lib/notifications/settings-catalog";
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("react-hot-toast", () => ({ default: toast }));
vi.mock("@/lib/staff-auth-headers", () => ({
  staffFetchInit: async (headers: HeadersInit) => ({
    credentials: "include",
    headers: { Authorization: "Bearer token", ...headers },
  }),
}));
let saved = createDefaultNotificationSettings();
let failSave = false;
beforeEach(() => {
  saved = createDefaultNotificationSettings();
  failSave = false;
  vi.clearAllMocks();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url, init) => {
      if (init?.method === "PUT" && !failSave) saved = JSON.parse(init.body);
      return { ok: !failSave, json: async () => ({ settings: saved }) };
    }),
  );
});
describe.each(["inApp", "push"] as const)("%s preferences", (channel) => {
  it.each(NOTIFICATION_CATEGORIES.flatMap((c) => c.events))(
    "persists $id independently",
    async (event) => {
      const view = render(<NotificationsSettingsPanel />);
      await screen.findByRole("checkbox", { name: event.label });
      if (channel === "push")
        fireEvent.click(
          screen.getByRole("tab", { name: /Push Notifications/ }),
        );
      fireEvent.click(screen.getByRole("checkbox", { name: event.label }));
      fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
      await waitFor(() =>
        expect(toast.success).toHaveBeenCalledWith(
          "Notification preferences saved",
        ),
      );
      expect(saved[channel].events[event.id]).toBe(false);
      expect(
        saved[channel === "push" ? "inApp" : "push"].events[event.id],
      ).toBe(true);
      const init = vi
        .mocked(fetch)
        .mock.calls.find(([, options]) => options?.method === "PUT")![1]!;
      expect(init.headers).toMatchObject({
        Authorization: "Bearer token",
        "Content-Type": "application/json",
      });
      view.unmount();
      render(<NotificationsSettingsPanel />);
      await screen.findByRole("checkbox", { name: event.label });
      if (channel === "push")
        fireEvent.click(
          screen.getByRole("tab", { name: /Push Notifications/ }),
        );
      expect(
        screen.getByRole("checkbox", { name: event.label }),
      ).not.toBeChecked();
    },
  );
  it.each(NOTIFICATION_CATEGORIES)(
    "toggles and cancels $id",
    async (category) => {
      render(<NotificationsSettingsPanel />);
      await screen.findByRole("switch", { name: `Enable ${category.title}` });
      if (channel === "push")
        fireEvent.click(
          screen.getByRole("tab", { name: /Push Notifications/ }),
        );
      fireEvent.click(
        screen.getByRole("switch", { name: `Enable ${category.title}` }),
      );
      for (const event of category.events)
        expect(
          screen.getByRole("checkbox", { name: event.label }),
        ).toBeDisabled();
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      for (const event of category.events)
        expect(
          screen.getByRole("checkbox", { name: event.label }),
        ).toBeChecked();
    },
  );
});
it.each([
  "Email Digest",
  "Push Notifications",
  "Desktop alerts",
  "Enable quiet hours",
])("persists %s", async (name) => {
  render(<NotificationsSettingsPanel />);
  const toggle = await screen.findByRole("switch", { name });
  const checked = toggle.getAttribute("aria-checked");
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() => expect(toast.success).toHaveBeenCalled());
  expect(toggle.getAttribute("aria-checked")).not.toBe(checked);
});
it("retains unsaved edits after a failed save", async () => {
  render(<NotificationsSettingsPanel />);
  fireEvent.click(await screen.findByRole("switch", { name: "Email Digest" }));
  failSave = true;
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      "Could not save notification preferences",
    ),
  );
  expect(saved.emailDigest).toBe(true);
  expect(screen.getByRole("button", { name: "Save Changes" })).toBeEnabled();
});
it("retries a failed load and never offers to overwrite with defaults", async () => {
  vi.mocked(fetch).mockRejectedValueOnce(new Error("offline"));
  render(<NotificationsSettingsPanel />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not load");
  expect(screen.queryByRole("button", { name: "Save Changes" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(
    await screen.findByRole("switch", { name: "Email Digest" }),
  ).toHaveAttribute("aria-checked", "true");
});

it("blocks equal quiet hours before saving and saves after correcting the time", async () => {
  saved.quietHoursEnabled = true;
  saved.quietHoursFrom = "22:00";
  saved.quietHoursTo = "07:00";
  render(<NotificationsSettingsPanel />);
  const from = await screen.findByLabelText("From");
  fireEvent.change(from, { target: { value: "07:00" } });
  expect(screen.getByRole("alert")).toHaveTextContent("different start and end times");
  expect(from).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByRole("button", { name: "Save Changes" })).toBeDisabled();
  expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
  fireEvent.change(from, { target: { value: "21:00" } });
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() => expect(toast.success).toHaveBeenCalled());
  expect(saved).toMatchObject({ quietHoursEnabled: true, quietHoursFrom: "21:00", quietHoursTo: "07:00" });
});
