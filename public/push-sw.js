// Added to the service worker (see importScripts in vite.config.ts). Runs even when the app is closed.
const VIEWS = ['money', 'today', 'home'];

async function openPages() {
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true });
}

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data.json();
  } catch {
    // The browser requires a notification for every push, so show a general one
  }
  const show = self.registration.showNotification(message.title || 'Tiffin Ledger', {
    body: message.body || '',
    icon: '/pwa-192x192.png',
    badge: '/push-badge.png',
    // Takes the place of an older message about the same thing, but still rings
    ...(message.tag ? { tag: message.tag, renotify: true } : {}),
    data: { view: message.view, mealType: message.mealType, date: message.date },
  });
  // An open app gets the new data right away
  const refresh = openPages().then((pages) =>
    pages.forEach((page) => page.postMessage({ type: 'tiffin-sync' }))
  );
  event.waitUntil(Promise.all([show, refresh]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { view: wanted, mealType, date } = event.notification.data || {};
  const view = VIEWS.includes(wanted) ? wanted : 'home';
  const query = new URLSearchParams({ view, ...(mealType && date ? { mealType, date } : {}) });
  event.waitUntil(
    openPages().then(async (pages) => {
      if (pages.length === 0) return self.clients.openWindow(`/?${query}`);
      await pages[0].focus().catch(() => undefined);
      pages[0].postMessage({ type: 'tiffin-open', view, mealType, date });
    })
  );
});
