import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'

test('push worker displays a tagged alert and opens only the matching local route', async () => {
  const handlers = {}, shown = [], opened = []
  const self = {
    location: { origin: 'https://example.org' },
    addEventListener: (event, fn) => { handlers[event] = fn },
    registration: { showNotification: (title, options) => shown.push({ title, ...options }) },
    clients: { matchAll: async () => [], openWindow: url => opened.push(url) }
  }
  vm.runInNewContext(await readFile(new URL('../public/wicket-alerts/sw.js', import.meta.url), 'utf8'), { self, URL })
  const payload = { matchId: 'demo', title: 'Demo wicket', body: 'Bowled', tag: 'wicket-test-3' }
  let pending
  const waitUntil = value => { pending = value }
  handlers.push({ data: { json: () => payload }, waitUntil })
  assert.equal(shown[0].tag, payload.tag)
  handlers.notificationclick({ notification: { ...shown[0], close() {} }, waitUntil })
  await pending
  handlers.notificationclick({ notification: { data: { matchId: '../admin' }, close() {} }, waitUntil })
  assert.deepEqual(opened, ['https://example.org/matches/demo'])
  assert.equal(handlers.fetch, undefined)
})

test('alerts require an explicit click and support restoring, disabling, denied and unsupported states',
  { timeout: 75000 }, async t => {
    const vite = await createServer({ mode: 'test', envFile: false, cacheDir: 'node_modules/.vite-push-test',
      server: { host: '127.0.0.1', port: 0, hmr: false },
      define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/'),
        'import.meta.env.VITE_VAPID_PUBLIC_KEY': JSON.stringify('AQID') } })
    t.after(() => vite.close())
    await vite.listen()
    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
    const browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN }
      : { channel: process.platform === 'win32' ? 'msedge' : 'chrome' })
    t.after(() => browser.close())
    const page = await browser.newPage()
    page.setDefaultTimeout(15000)
    const match = { id: 'demo', isDemo: true, status: 'live', innings: [],
      teamA: { name: 'Stars' }, teamB: { name: 'Kings' } }
    const operations = []
    await page.routeWebSocket(/.*/, () => {})
    await page.route('**/*', route => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== origin) return route.abort()
      if (!url.pathname.startsWith('/api/')) return route.continue()
      if (url.pathname.startsWith('/api/matches/demo/wicket-alerts')) {
        operations.push([request.method(), !!request.headers().authorization])
        return route.fulfill({ json: { enabled: request.method() !== 'DELETE' } })
      }
      return route.fulfill({ json: { matches: [match], messages: [], balls: [] } })
    })
    await page.addInitScript(() => {
      const user = { id: 'fan', role: 'fan', name: 'Fan', email: 'test@example.org' }
      const token = 'test.' + btoa(JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + 300 })) + '.test'
      sessionStorage.setItem('krikbuzz.session', JSON.stringify({ user, token }))
      window.prompts = 0
      const mode = location.search
      Object.defineProperty(window, 'PushManager', { value: mode === '?unsupported' ? undefined : class {} })
      Object.defineProperty(window, 'Notification', { value: {
        permission: 'default', requestPermission: async () => {
          window.prompts++
          return mode === '?deny' ? 'denied' : 'granted'
        }
      } })
      const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/fake',
        toJSON() { return { endpoint: this.endpoint, keys: {} } } }
      Object.defineProperty(navigator, 'serviceWorker', { value: {
        register: async () => ({ pushManager: {
          getSubscription: async () => sessionStorage.subscribed ? subscription : null,
          subscribe: async () => { sessionStorage.subscribed = 'yes'; return subscription }
        } })
      } })
    })
    const url = origin + '/matches/demo'
    const enable = page.getByRole('button', { name: 'Enable Wicket Alerts' })
    const disable = page.getByRole('button', { name: 'Disable Wicket Alerts' })
    await page.goto(url + '?unsupported')
    await page.getByText(/Wicket alerts are unsupported/).waitFor()
    await page.goto(url + '?deny')
    await enable.waitFor()
    assert.equal(await page.evaluate(() => window.prompts), 0)
    await enable.click()
    await page.getByText(/Notifications are blocked/).waitFor()
    assert.deepEqual(operations, [])
    await page.goto(url)
    await enable.click()
    await disable.waitFor()
    await page.reload()
    await disable.click()
    await page.getByText('Wicket alerts disabled.').waitFor()
    assert.equal(await page.evaluate(() => window.prompts), 0)
    assert.deepEqual(operations, [['PUT', true], ['POST', true], ['DELETE', true]])
  })
