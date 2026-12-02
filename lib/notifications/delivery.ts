import {
  NOTIFICATION_CATEGORIES,
  type NotificationSettingsState,
} from "./settings-catalog";

export function notificationEvent(type: string | null) {
  const event =
    type === "profession_document_expired"
      ? "document_expiring"
      : type === "candidate_agreement_signed"
        ? "contract_agreement_updates"
        : type;
  for (const category of NOTIFICATION_CATEGORIES) {
    const match = category.events.find((e) => e.id === event);
    if (match) return { category: category.id, event: match.id };
  }
  return null;
}

export function allowsNotification(
  settings: NotificationSettingsState,
  type: string | null,
  channel: "inApp" | "push",
) {
  const match = notificationEvent(type);
  return (
    (channel !== "push" || settings.pushEnabled) &&
    (!match ||
      (settings[channel].categoriesEnabled[match.category] &&
        settings[channel].events[match.event]))
  );
}

/** Quiet hours silence desktop banners; the inbox retains notifications. Uses browser local time. */
export function isQuietHour(
  settings: NotificationSettingsState,
  now = new Date(),
  timezone?: string,
) {
  if (!settings.quietHoursEnabled) return false;
  let time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  if (timezone) {
    try {
      time = new Intl.DateTimeFormat("en-GB", {
        timeZone: timezone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(now);
    } catch {
      time = new Intl.DateTimeFormat("en-GB", {
        timeZone: "America/New_York",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(now);
    }
  }
  return settings.quietHoursFrom < settings.quietHoursTo
    ? time >= settings.quietHoursFrom && time < settings.quietHoursTo
    : time >= settings.quietHoursFrom || time < settings.quietHoursTo;
}
