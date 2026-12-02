self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    const message = event.data?.json();
    if (!message) return;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (message.desktop === false && windows.some((client) => client.visibilityState === "visible")) return;
    await self.registration.showNotification(message.title || "BrassHR", {
      body: message.body || "You have a new update.", tag: message.tag,
      icon: "/favicon.ico", data: { link: message.link },
    });
  })());
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const path = event.notification.data?.link;
    const url = new URL(typeof path === "string" && path.startsWith("/") && !path.startsWith("//") ? path : "/admin_recruiter/dashboard", self.location.origin);
    if (url.origin !== self.location.origin) return;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const target = windows.find((client) => new URL(client.url).origin === url.origin);
    if (target) { await target.navigate(url.href); await target.focus(); }
    else await self.clients.openWindow(url.href);
  })());
});
