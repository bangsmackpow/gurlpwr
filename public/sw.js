const SHELL_CACHE = 'gurlpwr-shell-v2'
const ASSET_CACHE = 'gurlpwr-assets-v2'
const API_CACHE = 'gurlpwr-api-v2'
const CACHE_PREFIX = 'gurlpwr-'
const ACTIVE_CACHES = [SHELL_CACHE, ASSET_CACHE, API_CACHE]

const SHELL_URLS = [
  '/',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/icon-96.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/icon-badge-96.png',
]

// A cached API payload is a comfort, not the truth: entry lists and live mats
// move constantly, so very old snapshots are dropped instead of being shown as
// if they were current.
const API_MAX_AGE = 6 * 60 * 60 * 1000

const CREDENTIAL_DB = 'gurlpwr-sw'
const CREDENTIAL_STORE = 'credentials'

const OFFLINE_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>gurlpwr — offline</title>
<style>
  :root { color-scheme: dark }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0b0d10; color: #f4f1e8; font-family: system-ui, -apple-system, sans-serif; padding: 2rem; text-align: center }
  h1 { font-size: 1.5rem; letter-spacing: .12em; text-transform: uppercase; margin: 0 0 .5rem }
  p { color: #9aa0aa; margin: 0 0 1.5rem; line-height: 1.5 }
  a { display: inline-block; padding: .7rem 1.2rem; border-radius: .6rem; background: #e23b3b; color: #fff; font-weight: 700; text-decoration: none; letter-spacing: .08em; text-transform: uppercase; font-size: .8rem }
</style></head>
<body><main><h1>gurlpwr</h1>
<p>You are offline and this page has not been opened on this device yet.<br>Reconnect once to cache it.</p>
<a href="/">Try again</a></main></body></html>`

self.addEventListener('install', (event) => {
  event.waitUntil(precacheShell())
})

// The new worker waits until a page asks for it (see src/lib/pwa.ts), so an
// in-progress session never swaps runtimes underneath a running match view.
addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys
          .filter(
            (key) =>
              key.startsWith(CACHE_PREFIX) && !ACTIVE_CACHES.includes(key),
          )
          .map((key) => caches.delete(key)),
      )
      await self.clients.claim()
    })(),
  )
})

async function precacheShell() {
  const cache = await caches.open(SHELL_CACHE)
  // One bad URL must not fail the whole install (deploys can be mid-flight).
  await Promise.all(
    SHELL_URLS.map(async (url) => {
      try {
        await cache.add(new Request(url, { cache: 'reload' }))
      } catch (error) {
        console.warn('sw: could not precache', url, error)
      }
    }),
  )
}

function stamped(response) {
  const headers = new Headers(response.headers)
  headers.set('x-sw-cached-at', String(Date.now()))
  return response
    .clone()
    .blob()
    .then(
      (body) =>
        new Response(body, {
          status: response.status,
          statusText: response.statusText,
          headers,
        }),
    )
}

async function cachePut(cache, request, response) {
  try {
    const entry = await stamped(response)
    await cache.put(request, entry)
  } catch (error) {
    console.warn('sw: cache put failed', request.url, error)
  }
}

async function cacheMatch(cache, request, maxAge) {
  const cached = await cache.match(request)
  if (!cached) return null
  if (!maxAge) return cached

  const cachedAt = Number(cached.headers.get('x-sw-cached-at') || 0)
  if (!cachedAt || Date.now() - cachedAt > maxAge) {
    await cache.delete(request)
    return null
  }
  return cached
}

async function networkFirst(event, cacheName, fallback, maxAge) {
  const request = event.request
  const cache = await caches.open(cacheName)
  try {
    const response = await fetch(request)
    if (response && response.status === 200) {
      event.waitUntil(cachePut(cache, request, response.clone()))
    }
    return response
  } catch {
    const cached = await cacheMatch(cache, request, maxAge)
    if (cached) return cached
    return fallback()
  }
}

async function cacheFirst(event, cacheName) {
  const request = event.request
  const cache = await caches.open(cacheName)
  const cached = await cacheMatch(cache, request)
  if (cached) return cached
  const response = await fetch(request)
  if (response && response.status === 200) {
    event.waitUntil(cachePut(cache, request, response.clone()))
  }
  return response
}

function offlineResponse() {
  return new Response(OFFLINE_HTML, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  })
}

function offlineJson() {
  return new Response(
    JSON.stringify({
      ok: false,
      data: null,
      error: 'You are offline and this request is not cached.',
    }),
    {
      status: 503,
      headers: { 'content-type': 'application/json' },
    },
  )
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    event.respondWith(
      networkFirst(event, SHELL_CACHE, async () => {
        const cache = await caches.open(SHELL_CACHE)
        return (await cache.match('/')) || offlineResponse()
      }),
    )
    return
  }

  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      networkFirst(event, API_CACHE, offlineJson, API_MAX_AGE),
    )
    return
  }

  if (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/icons/') ||
    /\.(?:css|js|png|svg|webp|woff2?)$/.test(url.pathname)
  ) {
    event.respondWith(cacheFirst(event, ASSET_CACHE))
  }
})

function base64ToUint8Array(value) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4)
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const bytes = new Uint8Array(raw.length)
  for (let index = 0; index < raw.length; index += 1) {
    bytes[index] = raw.charCodeAt(index)
  }
  return bytes
}

function openCredentialDb() {
  return new Promise((resolve) => {
    const request = indexedDB.open(CREDENTIAL_DB, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(CREDENTIAL_STORE)) {
        db.createObjectStore(CREDENTIAL_STORE)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
  })
}

/**
 * The household key and VAPID key are mirrored into IndexedDB by the page
 * (src/lib/pwa.ts) so a rotated push subscription can be re-registered with no
 * tab open. localStorage is not reachable from a service worker.
 */
async function readCredentials() {
  const db = await openCredentialDb()
  if (!db) return {}
  return new Promise((resolve) => {
    const result = {}
    let pending = 2
    const done = () => {
      pending -= 1
      if (pending === 0) {
        db.close()
        resolve(result)
      }
    }
    try {
      const store = db.transaction(CREDENTIAL_STORE, 'readonly').objectStore(CREDENTIAL_STORE)
      for (const key of ['householdKey', 'vapidPublicKey']) {
        const request = store.get(key)
        request.onsuccess = () => {
          if (typeof request.result === 'string') result[key] = request.result
          done()
        }
        request.onerror = () => done()
      }
    } catch {
      db.close()
      resolve(result)
    }
  })
}

async function postJson(path, body, householdKey) {
  return fetch(path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-household-key': householdKey,
    },
    body: JSON.stringify(body),
  })
}

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const credentials = await readCredentials()
      if (!credentials.householdKey) return

      let subscription = event.newSubscription || null
      if (!subscription && credentials.vapidPublicKey) {
        subscription = await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64ToUint8Array(credentials.vapidPublicKey),
        })
      }
      if (!subscription) return

      const json = subscription.toJSON()
      await postJson(
        '/api/push/subscribe',
        {
          subscription: { endpoint: json.endpoint, keys: json.keys },
        },
        credentials.householdKey,
      ).catch((error) => console.warn('sw: resubscribe failed', error))

      const old = event.oldSubscription
      if (old && old.endpoint !== subscription.endpoint) {
        await postJson(
          '/api/push/unsubscribe',
          { endpoint: old.endpoint },
          credentials.householdKey,
        ).catch(() => undefined)
      }
    })(),
  )
})

self.addEventListener('push', (event) => {
  let payload = {}
  try {
    payload = event.data ? event.data.json() : {}
  } catch {
    try {
      payload = { body: event.data ? event.data.text() : '' }
    } catch {
      payload = {}
    }
  }

  const title = payload.title || 'gurlpwr'
  const tag = payload.tag || 'gurlpwr-update'

  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body || 'Match update',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-badge-96.png',
      tag,
      renotify: Boolean(payload.tag),
      timestamp: Date.now(),
      data: { url: payload.url || '/' },
      actions: [{ action: 'open', title: 'Open' }],
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = event.notification.data?.url || '/'

  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      })
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin)) {
          await client.navigate(target).catch(() => undefined)
          return client.focus()
        }
      }
      return self.clients.openWindow(target)
    })(),
  )
})
