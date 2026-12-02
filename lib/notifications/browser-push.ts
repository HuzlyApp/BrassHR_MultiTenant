"use client";
import { staffFetchInit } from "@/lib/staff-auth-headers";
export async function enableBrowserPush() {
  if (
    !("Notification" in window) ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window)
  )
    throw new Error("Background push is unavailable in this browser.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission;
  const response = await fetch(
    "/api/admin/notification-settings/subscriptions",
    await staffFetchInit(),
  );
  const payload = await response.json();
  if (!response.ok || !payload.publicKey)
    throw new Error("Background push is not configured.");
  const registration = await navigator.serviceWorker.register(
    "/notification-sw.js",
    { scope: "/" },
  );
  await navigator.serviceWorker.ready;
  const bytes = Uint8Array.from(
    atob(payload.publicKey.replace(/-/g, "+").replace(/_/g, "/")),
    (c) => c.charCodeAt(0),
  );
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: bytes,
    }));
  const saved = await fetch("/api/admin/notification-settings/subscriptions", {
    ...(await staffFetchInit({ "Content-Type": "application/json" })),
    method: "POST",
    body: JSON.stringify(subscription.toJSON()),
  });
  if (!saved.ok)
    throw new Error("Could not save this device for push notifications.");
  window.dispatchEvent(new Event("notification-settings-updated"));
  return permission;
}
