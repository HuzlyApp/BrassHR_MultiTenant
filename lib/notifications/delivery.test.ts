import { describe, expect, it } from "vitest";
import {
  NOTIFICATION_CATEGORIES,
  createDefaultNotificationSettings,
} from "./settings-catalog";
import { allowsNotification, isQuietHour, notificationEvent } from "./delivery";
describe.each(NOTIFICATION_CATEGORIES)("$title delivery", (category) => {
  it.each(category.events)(
    "honors $id event and category switches independently",
    (event) => {
      const s = createDefaultNotificationSettings();
      expect(notificationEvent(event.id)).toEqual({
        category: category.id,
        event: event.id,
      });
      expect(allowsNotification(s, event.id, "inApp")).toBe(true);
      s.inApp.events[event.id] = false;
      expect(allowsNotification(s, event.id, "inApp")).toBe(false);
      expect(allowsNotification(s, event.id, "push")).toBe(true);
      s.push.categoriesEnabled[category.id] = false;
      expect(allowsNotification(s, event.id, "push")).toBe(false);
      s.push.categoriesEnabled[category.id] = true;
      s.pushEnabled = false;
      expect(allowsNotification(s, event.id, "push")).toBe(false);
    },
  );
});
it.each([
  [22, 0, true],
  [23, 59, true],
  [0, 0, true],
  [6, 59, true],
  [7, 0, false],
  [21, 59, false],
])("overnight quiet hours at %s:%s", (h, m, expected) => {
  const s = createDefaultNotificationSettings();
  s.quietHoursEnabled = true;
  expect(isQuietHour(s, new Date(2026, 11, 2, Number(h), Number(m)))).toBe(
    expected,
  );
});
it("supports daytime and disabled quiet hours", () => {
  const s = createDefaultNotificationSettings();
  s.quietHoursFrom = "09:00";
  s.quietHoursTo = "17:00";
  expect(isQuietHour(s, new Date(2026, 11, 2, 12))).toBe(false);
  s.quietHoursEnabled = true;
  expect(isQuietHour(s, new Date(2026, 11, 2, 9))).toBe(true);
  expect(isQuietHour(s, new Date(2026, 11, 2, 17))).toBe(false);
});
it("maps existing document/agreement producers and retains support/security alerts", () => {
  expect(notificationEvent("profession_document_expired")?.event).toBe(
    "document_expiring",
  );
  expect(notificationEvent("candidate_agreement_signed")?.event).toBe(
    "contract_agreement_updates",
  );
  expect(
    allowsNotification(
      createDefaultNotificationSettings(),
      "security_alert",
      "inApp",
    ),
  ).toBe(true);
});
