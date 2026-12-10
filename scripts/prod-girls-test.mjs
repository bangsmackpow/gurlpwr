import { chromium } from 'playwright'
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] })
const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
const page = await context.newPage()
const errors = []
page.on('pageerror', (err) => errors.push(err.message.slice(0, 200)))
page.on('console', (msg) => { if (msg.type() === 'error' && !msg.text().includes('404')) errors.push(msg.text().slice(0, 200)) })
await page.goto('https://gurlpwr.curtislamasters.workers.dev/settings', { waitUntil: 'networkidle', timeout: 90000 })
await page.waitForTimeout(3000)
const settings = await page.locator('body').innerText()
console.log('LYDIA_RULE', /Lydia Williams/.test(settings), /Girls/.test(settings), /high school/.test(settings), /170 lb/.test(settings))
console.log('KODI_RULE', /Kodi LaMasters/.test(settings), /middle school/.test(settings))
console.log('SNIP', settings.slice(settings.indexOf('Lydia Williams'), settings.indexOf('Lydia Williams') + 120).replace(/\n/g, ' | '))
const key = await page.evaluate(() => JSON.parse(localStorage.getItem('gurlpwr.state.v1')).householdKey)
await page.waitForTimeout(2500)
const scan = await page.evaluate(async (k) => {
  const res = await fetch('/api/scan', { method: 'POST', headers: { 'x-household-key': k } })
  return { status: res.status, body: await res.text() }
}, key)
console.log('SCAN', scan.status)
const household = await page.evaluate(async (k) => {
  const res = await fetch('/api/household', { headers: { 'x-household-key': k } })
  return res.json()
}, key)
console.log('SERVER_WATCHERS', JSON.stringify(household.data?.watchWrestlers))
const discovered = await page.evaluate(async (k) => {
  const res = await fetch('/api/discovered', { headers: { 'x-household-key': k } })
  return res.json()
}, key)
console.log('DISCOVERED', JSON.stringify(discovered.data))
console.log('KEY', key)
console.log('ERRORS', errors)
await browser.close()
