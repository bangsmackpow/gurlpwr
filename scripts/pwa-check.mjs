/**
 * End-to-end PWA check in a real Chromium.
 *
 *   npm run build
 *   npx playwright install chromium
 *   node scripts/pwa-check.mjs
 *
 * The script starts (and restarts) its own `vite preview` on PWA_CHECK_PORT, so
 * no server needs to be running. It temporarily edits dist/client/sw.js to test
 * the update flow and always restores it.
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const PORT = Number(process.env.PWA_CHECK_PORT ?? 4199)
const BASE = `http://127.0.0.1:${PORT}`
const CLIENT_DIR = 'dist/client'
const SW_PATH = `${CLIENT_DIR}/sw.js`
const VITE_BIN = 'node_modules/vite/bin/vite.js'

if (!existsSync(SW_PATH)) {
  console.error('No build found. Run `npm run build` first.')
  process.exit(1)
}

const results = []
function check(name, ok, detail) {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(`${label} timed out after ${ms}ms`), ms)),
  ])
}

async function waitForServer(ms = 40000) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE}/sw.js`)
      if (response.ok) return true
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return false
}

let server = null
async function startServer() {
  server = spawn(
    process.execPath,
    [VITE_BIN, 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock', '--host', '127.0.0.1'],
    { stdio: 'ignore' },
  )
  if (!(await waitForServer())) throw new Error('vite preview did not start')
}

async function stopServer() {
  if (!server) return
  const exited = new Promise((resolve) => server.once('exit', resolve))
  server.kill('SIGTERM')
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000))])
  server = null
  await new Promise((resolve) => setTimeout(resolve, 400))
}

const originalSw = readFileSync(SW_PATH, 'utf8')
let browser = null

try {
  await startServer()

  browser = await chromium.launch({
    // The headless shell denies the notifications permission; full Chromium grants it.
    channel: 'chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  await context.grantPermissions(['notifications'], { origin: BASE })
  const page = await context.newPage()

  const consoleErrors = []
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })

  await page.goto(BASE, { waitUntil: 'load' })

  const registration = await withTimeout(
    page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready
      for (let attempt = 0; attempt < 40; attempt += 1) {
        if (reg.active?.state === 'activated') break
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
      return { scope: reg.scope, active: reg.active?.state ?? null }
    }),
    20000,
    'serviceWorker.ready',
  )
  check('service worker activates', registration.active === 'activated', registration.active ?? registration)
  check('service worker scope is origin root', registration.scope === `${BASE}/`, registration.scope)

  await page.reload({ waitUntil: 'load' })
  check('page is controlled after reload', await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))

  const caches = await page.evaluate(async () => {
    const out = {}
    for (const name of await globalThis.caches.keys()) {
      const cache = await globalThis.caches.open(name)
      out[name] = (await cache.keys()).map((request) => new URL(request.url).pathname)
    }
    return out
  })
  const cacheNames = Object.keys(caches)
  check('namespaced caches created', cacheNames.length > 0 && cacheNames.every((name) => name.startsWith('gurlpwr-')), cacheNames.join(', '))
  check('shell cache holds the app document', (caches['gurlpwr-shell-v2'] ?? []).includes('/'))
  check('icons precached', (caches['gurlpwr-shell-v2'] ?? []).includes('/icons/icon-badge-96.png'))

  const manifest = await page.evaluate(async () => {
    const response = await fetch('/manifest.webmanifest')
    const json = await response.json()
    const icons = await Promise.all(
      json.icons.map(async (icon) => {
        const fetched = await fetch(icon.src)
        return { src: icon.src, status: fetched.status, type: fetched.headers.get('content-type') }
      }),
    )
    return { json, icons, status: response.status }
  })
  check('manifest is served', manifest.status === 200)
  check('manifest has a maskable icon', manifest.json.icons.some((icon) => icon.purpose === 'maskable'))
  check('manifest declares shortcuts', (manifest.json.shortcuts ?? []).length > 0, `${(manifest.json.shortcuts ?? []).length} shortcuts`)
  check(
    'every manifest icon resolves',
    manifest.icons.every((icon) => icon.status === 200 && /image\//.test(icon.type ?? '')),
    manifest.icons.map((icon) => `${icon.src}:${icon.status}`).join(' '),
  )

  const badge = await page.evaluate(async () => {
    const response = await fetch('/icons/icon-badge-96.png')
    return { status: response.status, bytes: (await response.arrayBuffer()).byteLength }
  })
  check('notification badge is a real image', badge.status === 200 && badge.bytes > 500, `${badge.bytes} bytes`)

  const credentials = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const request = indexedDB.open('gurlpwr-sw', 1)
        request.onerror = () => resolve({})
        request.onsuccess = () => {
          const db = request.result
          const store = db.transaction('credentials', 'readonly').objectStore('credentials')
          const out = {}
          let pending = 2
          const finish = () => {
            pending -= 1
            if (pending === 0) {
              db.close()
              resolve(out)
            }
          }
          for (const key of ['householdKey', 'vapidPublicKey']) {
            const read = store.get(key)
            read.onsuccess = () => {
              out[key] = typeof read.result === 'string' ? read.result.length : 0
              finish()
            }
            read.onerror = finish
          }
        }
      }),
  )
  check('household key mirrored to IndexedDB for the worker', credentials.householdKey > 15, `length ${credentials.householdKey}`)
  check('VAPID key mirrored to IndexedDB', credentials.vapidPublicKey > 20, `length ${credentials.vapidPublicKey}`)

  // Warm the API cache, then go offline.
  await page.evaluate(() => fetch('/api/config').then((response) => response.json()))
  await context.setOffline(true)

  const offlineApi = await page.evaluate(async () => {
    const response = await fetch('/api/config')
    const body = await response.json()
    return { status: response.status, ok: body.ok, hasKey: Boolean(body.data?.vapidPublicKey) }
  })
  check('cached API answer served offline', offlineApi.status === 200 && offlineApi.ok === true, `vapid key present: ${offlineApi.hasKey}`)

  const offlineNavigation = await withTimeout(
    page
      .goto(`${BASE}/search`, { waitUntil: 'domcontentloaded' })
      .then(() => true)
      .catch((error) => String(error)),
    20000,
    'offline navigation',
  )
  check('navigation works offline from the cached shell', offlineNavigation === true, offlineNavigation === true ? undefined : offlineNavigation)
  check('offline navigation renders the app shell', (await page.evaluate(() => document.title)).includes('gurlpwr'))

  await context.setOffline(false)

  const [worker] = context.serviceWorkers()
  const push = await withTimeout(
    worker.evaluate(async () => {
      const payload = JSON.stringify({ title: 'Test alert', body: 'Lydia is up on mat 3', url: '/', tag: 'test-alert' })
      self.dispatchEvent(new PushEvent('push', { data: payload }))
      await new Promise((resolve) => setTimeout(resolve, 700))
      return (await self.registration.getNotifications()).map((notification) => ({
        title: notification.title,
        body: notification.body,
        tag: notification.tag,
        url: notification.data?.url ?? null,
      }))
    }),
    20000,
    'push dispatch',
  )
  check('push renders a notification', push.length === 1, JSON.stringify(push))
  check(
    'push payload reaches the notification',
    push[0]?.body === 'Lydia is up on mat 3' && push[0]?.url === '/' && push[0]?.tag === 'test-alert',
    JSON.stringify(push[0] ?? null),
  )

  // Update flow. The preview server caches its ETag per file, so the changed
  // worker only becomes visible after the server restarts.
  writeFileSync(SW_PATH, `${originalSw}\n// update probe ${Date.now()}\n`)
  await stopServer()
  await startServer()

  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((reg) => reg.update()))
  const waiting = await page
    .waitForFunction(
      () => navigator.serviceWorker.getRegistration().then((reg) => reg.waiting?.state === 'installed'),
      undefined,
      { timeout: 25000 },
    )
    .then(() => true)
    .catch(() => false)
  check('updated worker waits instead of hijacking the session', waiting)

  const banner = await page
    .getByText('A new version of gurlpwr is ready.')
    .waitFor({ timeout: 10000 })
    .then(() => true)
    .catch(() => false)
  check('update banner appears', banner)

  const reloads = page.waitForEvent('load', { timeout: 20000 }).then(() => true).catch(() => false)
  await page
    .getByRole('button', { name: 'Refresh' })
    .click()
    .catch(() => undefined)
  check('refresh applies the update', await reloads)

  const afterUpdate = await page
    .waitForFunction(
      () => navigator.serviceWorker.getRegistration().then((reg) => !reg?.waiting && Boolean(navigator.serviceWorker.controller)),
      undefined,
      { timeout: 10000 },
    )
    .then(() => true)
    .catch(() => false)
  check('no worker left waiting after refresh', afterUpdate)

  const relevantErrors = consoleErrors.filter(
    (text) => !/favicon|Download the React DevTools|hydration|ERR_CONNECTION_REFUSED|Failed to fetch/i.test(text),
  )
  check('no unexpected console errors', relevantErrors.length === 0, relevantErrors.slice(0, 3).join(' | '))
} finally {
  writeFileSync(SW_PATH, originalSw)
  if (browser) await browser.close().catch(() => undefined)
  await stopServer()
}

const failed = results.filter((entry) => !entry.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length > 0) process.exitCode = 1
