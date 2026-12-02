import { z } from "zod";
import {
  NOTIFICATION_CATEGORIES,
  QUIET_HOUR_OPTIONS,
  createDefaultNotificationSettings,
} from "./settings-catalog";

const booleanFields = (keys: string[]) =>
  Object.fromEntries(keys.map((key) => [key, z.boolean()]));
const channel = z
  .object({
    categoriesEnabled: z
      .object(booleanFields(NOTIFICATION_CATEGORIES.map((c) => c.id)))
      .strict(),
    events: z
      .object(
        booleanFields(
          NOTIFICATION_CATEGORIES.flatMap((c) => c.events.map((e) => e.id)),
        ),
      )
      .strict(),
  })
  .strict();

export const notificationSettingsSchema = z
  .object({
    inApp: channel,
    push: channel,
    emailDigest: z.boolean(),
    digestFrequency: z.enum(["daily", "weekly"]).default("daily"),
    pushEnabled: z.boolean(),
    desktopPush: z.boolean(),
    quietHoursEnabled: z.boolean(),
    quietHoursFrom: z.enum(QUIET_HOUR_OPTIONS),
    quietHoursTo: z.enum(QUIET_HOUR_OPTIONS),
  })
  .strict()
  .refine((s) => !s.quietHoursEnabled || s.quietHoursFrom !== s.quietHoursTo, {
    message: "Quiet hours must have different start and end times.",
  });

export function parseNotificationSettings(value: unknown) {
  const result = notificationSettingsSchema.safeParse(value);
  return result.success
    ? (result.data as ReturnType<typeof createDefaultNotificationSettings>)
    : null;
}
