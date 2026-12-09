/* Push only: do not cache authenticated pages or API responses. */
self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let tag = "kk-notification";
      try {
        const data = event.data?.json();
        if (
          typeof data?.tag === "string" &&
          /^kk-notification-\d+$/.test(data.tag)
        )
          tag = data.tag;
      } catch {
        /* A malformed message still receives a private, generic alert. */
      }
      await self.registration.showNotification("Kara Krus", {
        body: "You have a new Kara Krus notification.",
        icon: "/logo-mark.png",
        badge: "/logo-mark.png",
        tag,
        data: { url: "/notifications" },
      });
    })(),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const url = new URL("/notifications", self.location.origin).href;
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin) {
          const navigated = await client.navigate(url);
          await (navigated || client).focus();
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
