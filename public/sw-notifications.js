/**
 * Service Worker extension for direct mobile device notifications (Android, iOS PWA & Desktop).
 * Handles notification clicks (focusing or opening the installed app at the relevant page)
 * and incoming Web Push messages.
 */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = (event.notification && event.notification.data) || {};
  const rawUrl = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/?page=notifications';

  let targetUrl = new URL('/?page=notifications', self.location.origin).href;
  try {
    const parsed = new URL(rawUrl, self.location.origin);
    if (parsed.origin === self.location.origin) {
      targetUrl = parsed.href;
    }
  } catch {
    // keep safe default same-origin URL
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client && client.url.startsWith(self.location.origin)) {
          try {
            client.postMessage({
              type: 'SLP_NOTIFICATION_NAVIGATE',
              page: typeof data.page === 'string' ? data.page : 'notifications',
            });
          } catch {
            // ignore postMessage errors
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'SLP Cement Work',
    body: 'You have a new update in your billing app.',
    url: '/?page=notifications',
    page: 'notifications',
    tag: 'slp-push',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          title: typeof parsed.title === 'string' ? parsed.title.slice(0, 100) : payload.title,
          body: typeof parsed.body === 'string' ? parsed.body.slice(0, 220) : payload.body,
          url: typeof parsed.url === 'string' && parsed.url.startsWith('/') ? parsed.url : payload.url,
          page: typeof parsed.page === 'string' ? parsed.page : payload.page,
          tag: typeof parsed.tag === 'string' ? parsed.tag : payload.tag,
        };
      }
    } catch {
      const text = event.data.text();
      if (text) payload.body = text.slice(0, 220);
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png?v=6',
      badge: '/pwa-192x192.png?v=6',
      tag: payload.tag,
      renotify: true,
      vibrate: [200, 90, 200],
      data: { url: payload.url, page: payload.page },
    })
  );
});
