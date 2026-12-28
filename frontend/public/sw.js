/**
 * public/sw.js
 * Service worker: web push notifications for the parish web app.
 *
 * Nothing is cached on purpose. Pages hold member data, and a cache could
 * show stale or private records on a shared phone.
 *
 * Expected push payload (JSON):
 *   { "title": "...", "body": "...", "url": "/dashboard/...", "tag": "..." }
 */

const DEFAULT_URL = '/';
const ICON = '/icons/icon-192.png';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json() || {};
    } catch {
      data = { body: event.data.text() };
    }
  }

  const options = {
    body: data.body || '',
    icon: ICON,
    badge: ICON,
    data: { url: data.url || DEFAULT_URL },
  };
  if (data.tag) options.tag = data.tag; // same tag replaces the older notice

  event.waitUntil(
    self.registration.showNotification(data.title || 'KKKT', options)
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  let target = new URL(event.notification.data?.url || DEFAULT_URL, self.location.origin);
  // Never open another website from a notification
  if (target.origin !== self.location.origin) {
    target = new URL(DEFAULT_URL, self.location.origin);
  }

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });

    const same = windows.find((w) => w.url === target.href);
    if (same) return same.focus();

    return self.clients.openWindow(target.href);
  })());
});
