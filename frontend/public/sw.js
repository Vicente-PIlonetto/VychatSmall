const CACHE_NAME = "vychat-v10";
const APP_SHELL = ["/manifest.webmanifest", "/icons/icon.svg", "/icons/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  if (event.request.method !== "GET" || url.pathname.startsWith("/api") || url.pathname.startsWith("/socket.io") || url.pathname.startsWith("/avatars")) {
    return;
  }

  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request).catch(() => new Response(`
        <!doctype html>
        <html lang="pt-BR">
          <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>VyChat</title></head>
          <body style="margin:0;background:#e7ebf2;color:#172033;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh">
            <main style="text-align:center"><h1>VyChat</h1><p>Sem conexão com o servidor.</p></main>
          </body>
        </html>
      `, { headers: { "Content-Type": "text/html; charset=UTF-8" } }))
    );
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});

/* ── Notificações push ── */

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "VyChat", body: event.data?.text() || "Nova mensagem" };
  }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    // Se o app está aberto e na frente, a própria página já mostra a mensagem.
    if (windows.some((client) => client.visibilityState === "visible" && client.focused)) return;

    // Junta várias mensagens da mesma conversa numa notificação só.
    const previous = await self.registration.getNotifications({ tag: data.tag });
    const count = (previous[0]?.data?.count || 0) + 1;
    const body = count > 1 ? `${data.body}\n+${count - 1} ${count - 1 === 1 ? "mensagem" : "mensagens"}` : data.body;

    await self.registration.showNotification(data.title || "VyChat", {
      body,
      tag: data.tag,
      renotify: true,
      icon: data.icon || "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      data: { conversationId: data.conversationId, url: data.url, count },
      vibrate: [80, 40, 80]
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const conversationId = event.notification.data?.conversationId;
  const targetUrl = event.notification.data?.url;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const client = windows.find((item) => new URL(item.url).origin === self.location.origin);
    if (client) {
      await client.focus();
      if (conversationId) client.postMessage({ type: "open-conversation", conversationId });
      else if (targetUrl) client.navigate?.(targetUrl);
      return;
    }
    await self.clients.openWindow(conversationId ? `/?c=${encodeURIComponent(conversationId)}` : targetUrl || "/");
  })());
});
