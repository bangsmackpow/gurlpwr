const SHELL_CACHE = 'gurlpwr-shell-v1'
const ASSET_CACHE = 'gurlpwr-assets-v1'
const API_CACHE = 'gurlpwr-api-v1'
const SHELL_URLS = [
  '/',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                ![SHELL_CACHE, ASSET_CACHE, API_CACHE].includes(key),
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

async function networkFirst(request, cacheName, fallback) {
  const cache = await caches.open(cacheName)
  try {
    const response = await fetch(request)
    if (response && response.status === 200) {
      cache.put(request, response.clone()).catch(() => undefined)
    }
    return response
  } catch {
    const cached = await cache.match(request)
    if (cached) return cached
    return fallback()
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(ASSET_CACHE)
  const cached = await cache.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response && response.status === 200) {
    cache.put(request, response.clone()).catch(() => undefined)
  }
  return response
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    event.respondWith(
      networkFirst(request, SHELL_CACHE, async () => {
        const cache = await caches.open(SHELL_CACHE)
        const shell = await cache.match('/')
        return (
          shell ||
          new Response(
            '<!doctype html><title>gurlpwr offline</title><body style="background:#0b0d10;color:#f4f1e8;font-family:system-ui;padding:2rem"><h1>gurlpwr</h1><p>You are offline. Open the app once with a connection to cache it.</p></body>',
            { headers: { 'content-type': 'text/html' } },
          )
        )
      }),
    )
    return
  }

  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      networkFirst(
        request,
        API_CACHE,
        () =>
          new Response(
            JSON.stringify({
              ok: false,
              data: null,
              error: 'You are offline and this request is not cached.',
            }),
            {
              status: 503,
              headers: { 'content-type': 'application/json' },
            },
          ),
      ),
    )
    return
  }

  if (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/icons/') ||
    /\.(?:css|js|png|svg|webp|woff2?)$/.test(url.pathname)
  ) {
    event.respondWith(cacheFirst(request))
  }
})

self.addEventListener('push', (event) => {
  let payload = {
    title: 'gurlpwr',
    body: 'Match update',
    url: '/',
    tag: undefined,
  }
  try {
    if (event.data) payload = { ...payload, ...event.data.json() }
  } catch {
    // Keep the fallback message.
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: payload.tag,
      data: { url: payload.url || '/' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = event.notification.data?.url || '/'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(
      (clients) => {
        for (const client of clients) {
          if ('focus' in client) {
            client.navigate(target)
            return client.focus()
          }
        }
        return self.clients.openWindow(target)
      },
    ),
  )
})
