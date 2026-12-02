import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import webpush from "web-push";
import { Resend } from "resend";
import { buildResendFromHeader } from "@/lib/email/from-address";
import { createDefaultNotificationSettings } from "./settings-catalog";
import { parseNotificationSettings } from "./settings-schema";
import { allowsNotification, isQuietHour } from "./delivery";
import { isStaffRole, parseAppRole } from "@/lib/auth/app-role";

type Job = {
  id: string;
  tenant_id: string;
  user_id: string;
  notification_id: string | null;
  channel: "push" | "digest";
  dedupe_key: string;
  attempts: number;
  created_at: string;
};
type Subscription = {
  id: string;
  endpoint: string;
  keys: { auth: string; p256dh: string };
};
export type NotificationProviders = {
  push: (subscription: Subscription, payload: string) => Promise<unknown>;
  email: (
    to: string,
    subject: string,
    text: string,
    key: string,
  ) => Promise<unknown>;
};
const providers: NotificationProviders = {
  push: (subscription, payload) => {
    if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY)
      throw new Error("Web push is not configured");
    return webpush.sendNotification(subscription, payload, {
      TTL: 3600,
      timeout: 10_000,
      vapidDetails: {
        subject: process.env.VAPID_SUBJECT || "mailto:support@brasshr.com",
        publicKey: process.env.VAPID_PUBLIC_KEY,
        privateKey: process.env.VAPID_PRIVATE_KEY,
      },
    });
  },
  email: async (to, subject, text, key) => {
    if (!process.env.RESEND_API_KEY) throw new Error("Email is not configured");
    const result = await new Resend(process.env.RESEND_API_KEY).emails.send(
      {
        from: buildResendFromHeader({ from_email_local_part: "notifications" }),
        to,
        subject,
        text,
      },
      { idempotencyKey: key },
    );
    if (result.error) throw new Error(result.error.message);
    return result.data;
  },
};

export function quietInTimezone(
  settings: ReturnType<typeof createDefaultNotificationSettings>,
  timezone: string,
  now: Date,
) {
  return isQuietHour(settings, now, timezone);
}

/** Jobs are claimed atomically; each external send has a stable idempotency key/tag. */
export async function dispatchNotifications(
  db: SupabaseClient,
  options: {
    tenantId?: string;
    now?: Date;
    providers?: NotificationProviders;
    schedule?: boolean;
  } = {},
) {
  const now = options.now ?? new Date();
  const send = options.providers ?? providers;
  if (options.schedule !== false) {
    const result = await db.rpc("enqueue_scheduled_notifications", {
      p_now: now.toISOString(),
      p_tenant_id: options.tenantId ?? null,
    });
    if (result.error) throw result.error;
  }
  const claimed = await db.rpc("claim_notification_delivery_jobs", {
    p_limit: 50,
    p_tenant_id: options.tenantId ?? null,
  });
  if (claimed.error) throw claimed.error;
  const counts = { sent: 0, skipped: 0, deferred: 0, failed: 0 };
  for (const job of (claimed.data ?? []) as Job[]) {
    const update = async (patch: Record<string, unknown>) => {
      const result = await db
        .from("notification_delivery_jobs")
        .update(patch)
        .eq("id", job.id)
        .eq("tenant_id", job.tenant_id)
        .eq("user_id", job.user_id);
      if (result.error) throw result.error;
    };
    try {
      const [pref, user, membership, account] = await Promise.all([
        db
          .from("notification_preferences")
          .select("settings,digest_frequency")
          .eq("tenant_id", job.tenant_id)
          .eq("user_id", job.user_id)
          .maybeSingle(),
        db
          .from("users")
          .select("id,email,tenant_id,is_active,role")
          .eq("id", job.user_id)
          .maybeSingle(),
        db
          .from("user_roles")
          .select("is_active,role")
          .eq("tenant_id", job.tenant_id)
          .eq("user_id", job.user_id)
          .maybeSingle(),
        db
          .from("account_settings")
          .select("timezone")
          .eq("user_id", job.user_id)
          .maybeSingle(),
      ]);
      for (const result of [pref, user, membership, account])
        if (result.error) throw result.error;
      const settings = pref.data
        ? parseNotificationSettings(pref.data.settings)
        : createDefaultNotificationSettings();
      const hasMembership = membership.data
        ? membership.data.is_active !== false
        : user.data?.tenant_id === job.tenant_id;
      const role = parseAppRole(membership.data?.role ?? user.data?.role);
      if (
        !settings ||
        !user.data ||
        user.data.is_active === false ||
        !hasMembership ||
        !role ||
        !isStaffRole(role)
      ) {
        await update({ status: "skipped" });
        counts.skipped++;
        continue;
      }
      const notice = job.notification_id
        ? await db
            .from("notifications")
            .select("id,type,title,body,link,sent_at,is_read")
            .eq("tenant_id", job.tenant_id)
            .eq("user_id", job.user_id)
            .eq("id", job.notification_id)
            .maybeSingle()
        : null;
      if (notice?.error) throw notice.error;
      if (
        notice?.data?.type !== "security_alert" &&
        quietInTimezone(
          settings,
          account.data?.timezone || "America/New_York",
          now,
        )
      ) {
        await update({
          status: "pending",
          attempts: job.attempts - 1,
          available_at: new Date(now.getTime() + 15 * 60_000).toISOString(),
          locked_at: null,
        });
        counts.deferred++;
        continue;
      }
      if (job.channel === "push") {
        const notification = notice?.data;
        if (
          !notification ||
          notification.is_read ||
          !allowsNotification(settings, notification.type, "push")
        ) {
          await update({ status: "skipped" });
          counts.skipped++;
          continue;
        }
        const subscriptions = await db
          .from("notification_push_subscriptions")
          .select("id,endpoint,keys")
          .eq("tenant_id", job.tenant_id)
          .eq("user_id", job.user_id);
        if (subscriptions.error) throw subscriptions.error;
        let delivered = 0;
        for (const subscription of (subscriptions.data ??
          []) as Subscription[]) {
          try {
            // Keep private HR content in the authenticated inbox, not on a locked device.
            await send.push(
              subscription,
              JSON.stringify({
                title: "BrassHR notification",
                body: "You have a new update. Sign in to view it.",
                tag: notification.id,
                link: notification.link || "/admin_recruiter/dashboard",
                scope: job.tenant_id,
                desktop: settings.desktopPush,
              }),
            );
            delivered++;
          } catch (error) {
            const status = (error as { statusCode?: number }).statusCode;
            if (status === 404 || status === 410) {
              const removed = await db
                .from("notification_push_subscriptions")
                .delete()
                .eq("id", subscription.id)
                .eq("tenant_id", job.tenant_id)
                .eq("user_id", job.user_id);
              if (removed.error) throw removed.error;
            } else throw error;
          }
        }
        await update({
          status: delivered ? "sent" : "skipped",
          sent_at: delivered ? now.toISOString() : null,
          last_error: null,
        });
        counts[delivered ? "sent" : "skipped"]++;
      } else {
        if (!settings.emailDigest || !user.data.email) {
          await update({ status: "skipped" });
          counts.skipped++;
          continue;
        }
        const end = new Date(job.created_at);
        const days = pref.data?.digest_frequency === "weekly" ? 7 : 1;
        const start = new Date(end.getTime() - days * 24 * 60 * 60_000);
        const rows = await db
          .from("notifications")
          .select("id,type,title,body,sent_at")
          .eq("tenant_id", job.tenant_id)
          .eq("user_id", job.user_id)
          .gte("sent_at", start.toISOString())
          .lt("sent_at", end.toISOString())
          .order("sent_at", { ascending: false })
          .limit(200);
        if (rows.error) throw rows.error;
        const items = (rows.data ?? []).filter((item) =>
          allowsNotification(settings, item.type, "inApp"),
        );
        if (!items.length) {
          await update({ status: "skipped" });
          counts.skipped++;
          continue;
        }
        await send.email(
          user.data.email,
          "Your BrassHR notification summary",
          items.map((item) => item.title || "Notification").join("\n") +
            "\n\nSign in to BrassHR to view the details.",
          "notification-digest/" + job.id,
        );
        await update({
          status: "sent",
          sent_at: now.toISOString(),
          last_error: null,
        });
        counts.sent++;
      }
    } catch (error) {
      console.error(
        "[notifications:dispatch]",
        job.id,
        error instanceof Error ? error.message : "Delivery failed",
      );
      await update({
        status: job.attempts >= 5 ? "failed" : "pending",
        available_at: new Date(
          now.getTime() + Math.min(60, 2 ** job.attempts) * 60_000,
        ).toISOString(),
        locked_at: null,
        last_error: "Delivery failed; inspect server logs.",
      });
      counts.failed++;
    }
  }
  return counts;
}
