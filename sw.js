// Service worker: versioned precache of the app shell, cache-first for the
// shell, network-first for firebase-config.js, stale-while-revalidate for the
// Firebase SDK. Bump VERSION (and APP_VERSION in js/config.js) on every deploy —
// the app shows an "Update ready" toast and reloads on tap.
const VERSION = '1.14.0';
const SHELL = `bh-shell-${VERSION}`;
const RUNTIME = 'bh-runtime';

// The navigation shell is cached under './' only: static hosts (npx serve,
// GitHub Pages) redirect /index.html → /, and iOS Safari refuses to serve a
// redirected response from a service worker for a navigation.
const SHELL_URL = './';
const ASSETS = [
  './', './manifest.webmanifest',
  './css/app.css',
  './js/app.js', './js/views.js', './js/store.js', './js/sync.js', './js/db.js', './js/dates.js', './js/config.js', './js/obcall.js', './js/ui.js', './js/visits.js', './js/visitsview.js', './js/appointments.js', './js/decisions.js', './js/decisionsview.js', './js/symptoms.js', './js/symptomsview.js', './js/budget.js', './js/budgetview.js', './js/weekactions.js', './js/wombkeepers.js', './js/wombkeepersview.js', './js/reminders.js', './js/remindersview.js', './js/gallery.js', './js/galleryview.js',
  './data/seed.json', './data/lists.json', './data/resources.json', './data/symptoms.json', './data/week-actions.json', './data/wombkeepers.json',
  './fonts/fraunces.woff2', './fonts/nunito.woff2',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-192.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png', './icons/favicon-32.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await Promise.all(ASSETS.map(async (url) => {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`precache ${url}: ${res.status}`);
      await cache.put(url, await clean(res));
    }));
  })());
});

// Strip the `redirected` flag so a followed redirect can be served to a navigation.
async function clean(res) {
  if (!res.redirected) return res;
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers });
}

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== SHELL && k !== RUNTIME) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

// ---------- appointment reminders (sent by tools/reminders/send.mjs) ----------
// Every push must show something: iPhone cancels a subscription whose pushes don't.
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data?.json() || {}; } catch { /* not ours to read — still show the fallback */ }
  e.waitUntil(self.registration.showNotification(m.title || 'Baby Hightower', {
    body: m.body || '', icon: './icons/icon-192.png', badge: './icons/icon-192.png', data: { url: m.url || './' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(openApp(e.notification.data?.url));
});

// An open app is focused and told where to go (app.js moves the hash — no reload, nothing
// half-typed is lost); otherwise the app opens there.
async function openApp(path) {
  const scope = self.registration.scope;
  let url = new URL(path || './', scope);
  if (!url.href.startsWith(scope)) url = new URL(scope);
  const open = (await self.clients.matchAll({ type: 'window' })).find((c) => c.url.startsWith(scope));
  if (!open) return self.clients.openWindow(url.href);
  open.postMessage({ type: 'open', hash: url.hash });
  return open.focus();
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === location.origin) {
    // appointments/<key>.ics?ics=<the file> — answered here as text/calendar, which is what
    // makes iPhone Safari hand it to Apple Calendar (and desktop browsers download it).
    // Checked before the navigation branch: a tap on the link is a navigation.
    if (url.pathname.endsWith('.ics')) return e.respondWith(icsResponse(url));
    if (url.pathname.endsWith('/firebase-config.js')) return e.respondWith(networkFirst(req));
    if (req.mode === 'navigate') return e.respondWith(shellFirst(req));
    return e.respondWith(cacheFirst(req));
  }
  if (url.hostname === 'www.gstatic.com') return e.respondWith(staleWhileRevalidate(req));
});

function icsResponse(url) {
  const ics = url.searchParams.get('ics');
  if (!ics) return new Response('Not found', { status: 404 });
  const name = url.pathname.split('/').pop().replace(/[^\w.-]+/g, '') || 'appointment.ics';
  return new Response(ics, {
    status: 200,
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `inline; filename="${name}"`, 'Cache-Control': 'no-store' },
  });
}

async function shellFirst(req) {
  const shell = await caches.open(SHELL);
  return (await shell.match(SHELL_URL)) || networkFirst(req);
}

async function cacheFirst(req) {
  const hit = await caches.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) (await caches.open(RUNTIME)).put(req, await clean(res.clone()));
  return res;
}

async function networkFirst(req) {
  try {
    const res = await fetch(req);
    if (res.ok) (await caches.open(RUNTIME)).put(req, res.clone());
    return res;
  } catch {
    return (await caches.match(req)) || Response.error();
  }
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(RUNTIME);
  const hit = await cache.match(req);
  const fetching = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
  return hit || (await fetching) || Response.error();
}
