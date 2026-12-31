const CACHE_NAME = 'studyhall-assets-v8';

let autoAlertsEnabled = true;
let scheduledMessages = {};
let lastSwNotifiedKey = '';
let swTimer = null;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  // Delete ALL old caches (v1/v2/v3 mixes served stale app shells).
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Never cache API / functions / service worker itself.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/.netlify/functions/') || url.pathname === '/sw.js') return;
  // Navigation / HTML: network-first, NEVER serve cached index.
  if (req.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('.html')) {
    event.respondWith(fetch(req, { cache: 'no-store' }));
    return;
  }
  // Hashed build assets only: cache-first (immutable filenames).
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      }))
    );
    return;
  }
  // Everything else (icons/images/manifest): network-first, cache fallback.
  event.respondWith(
    fetch(req).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE_NAME).then((c) => c.put(req, copy));
      }
      return res;
    }).catch(() => caches.match(req))
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          if ('navigate' in client) client.navigate(target).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
    })
  );
});

function checkAndShowScheduledNotification(forceCurrentHour = false) {
  if (!autoAlertsEnabled || !self.registration) return;
  const now = new Date();
  const hour = now.getHours();
  const minute = now.getMinutes();

  if (!forceCurrentHour && minute !== 0) return;

  const today = now.toISOString().split('T')[0];
  const key = `${today}-${hour}`;
  if (lastSwNotifiedKey === key) return;

  const entry = scheduledMessages[hour];
  if (entry) {
    lastSwNotifiedKey = key;
    return self.registration.showNotification(entry.title, {
      body: entry.body,
      tag: `jarvis-hour-${hour}`,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      vibrate: [180, 90, 180]
    });
  }
}

function startSwBackgroundCheck() {
  if (swTimer) clearInterval(swTimer);
  swTimer = setInterval(() => {
    checkAndShowScheduledNotification(false);
  }, 30000);
}

// Browser Periodic Background Sync (fires even when app tab is closed on supported browsers)
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'jarvis-hourly-alerts') {
    event.waitUntil(Promise.resolve(checkAndShowScheduledNotification(true)));
  }
});

// Server Web Push listener (fires reliably even when phone app is completely closed)
self.addEventListener('push', (event) => {
  let payload = {
    title: 'Radha Study Hall Update',
    body: 'Scheduled study hall reminder ready.',
    tag: 'radha-push-alert',
    url: '/'
  };
  if (event.data) {
    try {
      payload = { ...payload, ...event.data.json() };
    } catch {
      payload.body = event.data.text();
    }
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      tag: payload.tag || 'radha-push-alert',
      renotify: true,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      vibrate: [180, 90, 180],
      data: { url: payload.url || '/' }
    })
  );
});

self.addEventListener('message', (event) => {
  if (!event.data) return;

  if (event.data.type === 'SHOW_NOTIFICATION') {
    const { title, options } = event.data;
    self.registration.showNotification(title, {
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      vibrate: [180, 90, 180],
      ...options
    });
  }

  if (event.data.type === 'SYNC_SCHEDULE') {
    autoAlertsEnabled = Boolean(event.data.enabled);
    scheduledMessages = event.data.schedule || {};
    if (autoAlertsEnabled) {
      startSwBackgroundCheck();
    } else if (swTimer) {
      clearInterval(swTimer);
      swTimer = null;
    }
  }
});
