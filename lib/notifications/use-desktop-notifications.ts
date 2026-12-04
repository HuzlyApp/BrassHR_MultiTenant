"use client";
import { useEffect } from "react";
import { staffFetchInit } from "@/lib/staff-auth-headers";
import { allowsNotification, isQuietHour } from "./delivery";
import { parseNotificationSettings } from "./settings-schema";

type Alert = {
  id: string;
  type: string | null;
  title: string;
  body: string | null;
  link: string | null;
  sent_at: string;
};

export function useDesktopNotifications(
  userId: string | null,
  tenantId: string | null,
) {
  useEffect(() => {
    if (!userId || !tenantId || !("Notification" in window)) return;
    let active = true;
    let busy = false;
    let initialized = false;
    const seen = new Set<string>();
    const poll = async () => {
      if (
        busy ||
        document.visibilityState === "hidden" ||
        Notification.permission !== "granted"
      )
        return;
      busy = true;
      try {
        const response = await fetch(
          "/api/admin/notification-settings?alerts=1",
          { ...(await staffFetchInit()), cache: "no-store" },
        );
        const payload = await response.json();
        const settings = parseNotificationSettings(payload.settings);
        if (
          !active ||
          !response.ok ||
          !settings ||
          payload.userId !== userId ||
          payload.tenantId !== tenantId
        )
          return;
        const registration =
          "serviceWorker" in navigator
            ? await navigator.serviceWorker.getRegistration("/")
            : null;
        const backgroundPush = registration
          ? await registration.pushManager.getSubscription()
          : null;
        for (const alert of (payload.alerts ?? []) as Alert[]) {
          if (seen.has(alert.id)) continue;
          seen.add(alert.id);
          // Do not replay old notifications when signing in or granting permission.
          if (
            backgroundPush ||
            !initialized ||
            !settings.desktopPush ||
            !allowsNotification(settings, alert.type, "push") ||
            (isQuietHour(settings, new Date(), payload.timezone) &&
              alert.type !== "security_alert")
          )
            continue;
          const banner = new Notification(alert.title || "BrassHR", {
            body: alert.body || "",
            tag: alert.id,
          });
          banner.onclick = () => {
            window.focus();
            if (alert.link?.startsWith("/") && !alert.link.startsWith("//"))
              window.location.assign(alert.link);
            banner.close();
          };
        }
        initialized = true;
      } catch {
        /* The next poll retries transient failures. */
      } finally {
        busy = false;
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 30_000);
    window.addEventListener("notification-settings-updated", poll);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("notification-settings-updated", poll);
    };
  }, [userId, tenantId]);
}
