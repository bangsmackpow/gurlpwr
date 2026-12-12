/**
 * End-to-end Web Push check: real browser subscription, real VAPID delivery
 * through the Worker, real notification.
 *
 *   npm run build
 *   node scripts/push-check.mjs
 *
 * Starts its own `vite preview` (PUSH_CHECK_PORT, default 4207). A persistent
 * Chromium profile is required: an ephemeral context cannot register with the
 * push service ("Registration failed - permission denied").
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const PORT = Number(process.env.PUSH_CHECK_PORT ?? 4207)
const BASE = `http://127.0.0.1:${PORT}`
const PROFILE = join(tmpdir(), 'gurlpwr-push-check-profile')

const results = []
function check(name, ok, detail) {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}

if (!existsSync('dist/client/sw.js')) {
  console.error('No build found. Run `npm run build` first.')
  process.exit(1)
}

const server = spawn(
  process.execPath,
  [
    'node_modules/vite/bin/vite.js',
    'preview',
    '--port',
    String(PORT),
    '--strictPort',
    '--bypass-lock',
    '--host',
    '127.0.0.1',
  ],
  { stdio: 'ignore' },
)

async function waitForServer(ms = 40000) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${BASE}/api/config`)).ok) return true
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return false
}

let context = null
try {
  if (!(await waitForServer())) throw new Error('vite preview did not start')

  const empty = await fetch(`${BASE}/api/push/test`, {
    method: 'POST',
    headers: { 'x-household-key': 'push-check-household-0123456789' },
  })
  const emptyBody = await empty.json()
  check(
    'test endpoint explains a missing subscription',
    empty.status === 400 && /no device is subscribed/i.test(emptyBody.error ?? ''),
    emptyBody.error,
  )

  const config = await fetch(`${BASE}/api/config`)
    .then((response) => response.json())
    .then((body) => body.data.vapidPublicKey)
  check('server publishes a VAPID key', typeof config === 'string' && config.length > 40)

  context = await chromium.launchPersistentContext(PROFILE, {
    channel: 'chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  await context.grantPermissions(['notifications'], { origin: BASE })
  const page = await context.newPage()
  await page.goto(BASE, { waitUntil: 'load' })

  const outcome = await page.evaluate(async (vapidPublicKey) => {
    const householdKey = JSON.parse(
      localStorage.getItem('gurlpwr.state.v1') ?? '{}',
    ).householdKey
    if (!householdKey) return { error: 'no household key in localStorage' }

    const padding = '='.repeat((4 - (vapidPublicKey.length % 4)) % 4)
    const base64 = (vapidPublicKey + padding).replace(/-/g, '+').replace(/_/g, '/')
    const raw = atob(base64)
    const key = new Uint8Array(raw.length)
    for (let index = 0; index < raw.length; index += 1) key[index] = raw.charCodeAt(index)

    const registration = await navigator.serviceWorker.ready

    // Start from a clean subscription: an endpoint left over from a previous run
    // is usually already expired, which would only exercise the prune path.
    const existing = await registration.pushManager.getSubscription()
    if (existing) {
      await fetch('/api/push/unsubscribe', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-household-key': householdKey,
        },
        body: JSON.stringify({ endpoint: existing.endpoint }),
      }).catch(() => undefined)
      await existing.unsubscribe()
    }

    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key,
    })

    const subscribed = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-household-key': householdKey,
      },
      body: JSON.stringify({ subscription: subscription.toJSON() }),
    }).then((response) => response.status)

    const test = await fetch('/api/push/test', {
      method: 'POST',
      headers: { 'x-household-key': householdKey },
    })
    const body = await test.json()

    let notifications = []
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 500))
      notifications = (await registration.getNotifications()).map((notification) => ({
        title: notification.title,
        body: notification.body,
      }))
      if (notifications.length > 0) break
    }

    return {
      endpointHost: new URL(subscription.endpoint).host,
      subscribed,
      status: test.status,
      delivery: body.data,
      error: body.error,
      notifications,
    }
  }, config)

  check('subscription is stored', outcome.subscribed === 200, `push service ${outcome.endpointHost ?? '?'}`)
  check('worker reports a successful delivery', outcome.delivery?.sent === 1, JSON.stringify(outcome.delivery ?? outcome.error))
  check(
    'browser receives the pushed notification',
    outcome.notifications?.[0]?.title === 'gurlpwr test',
    JSON.stringify(outcome.notifications?.[0] ?? null),
  )
} finally {
  await context?.close().catch(() => undefined)
  server.kill('SIGTERM')
}

const failed = results.filter((entry) => !entry.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length > 0) process.exitCode = 1
