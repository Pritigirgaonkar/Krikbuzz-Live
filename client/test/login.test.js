import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'

const api = 'http://127.0.0.1:49199'
function success(role) {
  const user = { id: 'test-id', name: 'Test User', email: 'test@example.com', role }
  const claims = { id: user.id, role, exp: Math.floor(Date.now() / 1000) + 600 }
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
  return { user, token: 'mock.' + payload + '.test' }
}

test('login in Edge with isolated API responses', { timeout: 90000 }, async t => {
  const vite = await createServer({
    mode: 'test', envFile: false, cacheDir: 'node_modules/.vite-login-test',
    server: { host: '127.0.0.1', port: 5309, hmr: false },
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify(api) }
  })
  t.after(() => vite.close())
  await vite.listen()
  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
  const browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN }
    : { channel: process.platform === 'win32' ? 'msedge' : 'chrome' })
  t.after(() => browser.close())
  const p = await browser.newPage()
  p.setDefaultTimeout(12000)
  let mode = 401, count = 0
  let simulatorStatus = 403, starts = 0, checks = 0, dashboard = false
  const started = Promise.withResolvers(), release = Promise.withResolvers()
  const errors = []
  p.on('pageerror', e => errors.push(e.name))
  await p.routeWebSocket('**/ws/feed', () => {})
  await p.route('**/*', async route => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin === origin && req.method() === 'GET') return route.continue()
    if (url.origin !== api) return route.abort()
    if (url.pathname === '/api/health') {
      checks++
      return route.fulfill({ json: { status: 'ok' } })
    }
    if (url.pathname === '/api/predictions/me/stats') {
      assert.ok(req.headers().authorization?.startsWith('Bearer mock.'))
      return route.fulfill({ json: { stats: { totalPredictions: 4, correctPredictions: 2, settledPredictions: 4, accuracy: 50, points: 23 } } })
    }
    if (url.pathname === '/api/matches/demo/simulate') {
      assert.equal(req.method(), 'POST')
      assert.ok(req.headers().authorization?.startsWith('Bearer mock.'))
      starts++
      return route.fulfill({ status: simulatorStatus, json: simulatorStatus === 200
        ? { matchId: 'demo', status: 'live' } : { message: 'Admin access required.' } })
    }
    if (url.pathname === '/api/matches') return route.fulfill({ json: {
      liveFeed: { state: 'disabled', lastSuccess: null, activeIds: [] },
      matches: dashboard ? [{ id: 'demo', isDemo: true, provider: 'simulation', status: 'live',
        teamA: { name: 'India' }, teamB: { name: 'Australia' } }] : []
    } })
    if (url.pathname === '/api/leaderboard') return route.fulfill({ json: { leaderboard: [] } })
    if (url.pathname !== '/api/auth/login') return route.abort()
    count++
    assert.equal(req.method(), 'POST')
    assert.deepEqual(Object.keys(req.postDataJSON()).sort(), ['email', 'password'])
    assert.equal(req.postDataJSON().email, 'test@example.com')
    assert.ok(!req.headers().authorization)
    if (mode === 'network') return route.abort('connectionrefused')
    if (mode === 'timeout') return
    if (mode === 'fan') {
      started.resolve()
      await release.promise
    }
    if (typeof mode === 'number') return route.fulfill({ status: mode, json: {} })
    return route.fulfill({ json: success(mode) })
  })
  const login = origin + '/login'
  const email = p.getByLabel('Email address')
  const password = p.locator('#password')
  const button = p.getByRole('button', { name: 'Sign In', exact: true })
  const signOut = p.locator('header button').filter({ hasText: 'Sign Out' })
  await p.goto(login)
  await p.getByRole('heading', { name: 'Welcome Back!' }).waitFor()
  await p.evaluate(() => document.fonts.ready)

  await t.test('Login uses the Home wordmark and speed-line mark on both backgrounds', async () => {
    const metrics = logo => {
      const style = getComputedStyle(logo)
      const img = logo.querySelector('img')
      return [img.getAttribute('src'), img.width, img.height, logo.innerText, style.fontFamily,
        style.fontSize, style.fontWeight, style.fontStyle, style.textTransform, style.gap]
    }
    for (const width of [320, 390, 768, 1024, 1440]) {
      await p.setViewportSize({ width, height: 900 })
      const logos = p.locator('.logo:visible')
      assert.equal(await logos.count(), 3)
      const brand = await p.locator('header .logo').boundingBox()
      const actions = await p.locator('.auth-actions').boundingBox()
      assert.ok(brand.x + brand.width + 6 <= actions.x)
      const samples = await Promise.all([0, 1, 2].map(i => logos.nth(i).evaluate(metrics)))
      await p.locator('header .logo').click()
      await p.locator('.hero').waitFor()
      const home = await p.locator('header .logo').evaluate(metrics)
      for (const sample of samples) assert.deepEqual(sample, home)
      await p.goBack()
      await p.locator('#welcome').waitFor()
    }
  })

  await t.test('responsive layout and keyboard-sized viewport', async () => {
    for (const width of [320, 390, 768, 1024, 1440]) {
      await p.setViewportSize({ width, height: 850 })
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width)
      assert.equal(await p.locator('.auth-stadium').isVisible(), width >= 1024)
      assert.equal(await p.locator('.auth-mobile').isVisible(), width < 1024)
      assert.equal(await p.locator('header nav').isVisible(), width >= 1024)
      assert.ok((await button.boundingBox()).height >= 44)
    }
    await p.setViewportSize({ width: 390, height: 370 })
    await password.focus()
    await button.scrollIntoViewIfNeeded()
    const rect = await button.boundingBox()
    assert.ok(rect.y >= 0 && rect.y + rect.height <= 371)
    await p.setViewportSize({ width: 1440, height: 900 })
  })

  await t.test('navigation and signup links', async () => {
    for (const label of ['Sign Up', 'Create an Account']) {
      await p.getByRole('link', { name: label, exact: true }).click()
      await p.waitForURL(origin + '/signup')
      await p.getByRole('heading', { name: 'Create Your Account' }).waitFor()
      await p.goBack()
    }
    await p.getByText('Back to Home').click()
    await p.waitForURL(origin + '/')
    await p.locator('header .login').click()
    await p.waitForURL(login)
  })

  await t.test('validation and visibility toggle', async () => {
    await button.click()
    assert.equal(await p.getByRole('alert').count(), 2)
    await email.fill('bad@example')
    await button.click()
    await p.getByText('Enter a valid email address.').waitFor()
    assert.equal(count, 0)
    await email.fill('test@example.com')
    await password.fill('isolated example')
    await p.getByRole('button', { name: 'Show password' }).click()
    assert.equal(await password.getAttribute('type'), 'text')
    await p.getByRole('button', { name: 'Hide password' }).click()
    assert.equal(await password.getAttribute('type'), 'password')
  })

  await t.test('invalid credentials, validation, throttling, server, connection and timeout errors', async () => {
    for (const [status, text] of [[401, 'Invalid email'], [400, 'are required'], [429, 'Too many'],
      [500, 'temporarily unavailable'], ['network', 'Unable to connect'], ['timeout', 'timed out']]) {
      mode = status
      await button.click()
      await p.getByRole('alert').filter({ hasText: text }).waitFor()
      assert.equal(p.url(), login)
    }
  })

  await t.test('Enter, pending state, duplicate prevention, redirect, reload and sign out', async () => {
    mode = 'fan'
    const before = count
    await password.press('Enter')
    await started.promise
    assert.ok(await p.locator('button[type=submit]').isDisabled())
    await p.locator('form').evaluate(form => form.requestSubmit())
    release.resolve()
    await signOut.waitFor()
    assert.equal(count, before + 1)
    assert.equal(p.url(), origin + '/')
    await p.reload()
    await signOut.click()
    await p.reload()
    await p.locator('header .login').waitFor()
  })

  await t.test('server-provided admin role and expired session', async () => {
    mode = 'admin'
    await p.goto(login)
    await email.fill('test@example.com')
    await password.fill('isolated example')
    await button.click()
    await signOut.waitFor()
    assert.equal(await p.evaluate(() => JSON.parse(sessionStorage.getItem('krikbuzz.session')).user.role), 'admin')
    await p.evaluate(() => {
      const key = 'krikbuzz.session'
      const data = JSON.parse(sessionStorage.getItem(key))
      data.token = 'mock.' + btoa(JSON.stringify({ ...data.user, exp: 1 })) + '.test'
      sessionStorage.setItem(key, JSON.stringify(data))
    })
    await p.reload()
    await p.locator('header .login').waitFor()
  })
  await t.test('protected profile, verified stats, denied fan and logout', async () => {
    mode = 'fan'
    await p.goto(origin + '/profile')
    await p.waitForURL(login)
    await email.fill('test@example.com')
    await password.fill('isolated example')
    await button.click()
    await p.waitForURL(origin + '/profile')
    await p.locator('.account-stats dd').first().waitFor()
    assert.deepEqual(await p.locator('.account-stats dd').allTextContents(), ['4', '2', '50%', '23'])
    assert.equal(await p.locator('.account-identity .avatar').textContent(), 'TU')
    assert.equal(await p.locator('.account-identity p').textContent(), 'test@example.com')
    await p.goto(origin + '/admin')
    await p.getByText('Access denied').waitFor()
    assert.equal(checks, 0)
    assert.equal(starts, 0)
    await p.getByText('Back to profile').click()
    await p.getByRole('button', { name: 'Logout' }).click()
    await p.waitForURL(login)
  })
  await t.test('admin simulation requires confirmation and respects server denial', async () => {
    dashboard = true
    mode = 'admin'
    await p.goto(origin + '/admin')
    await p.waitForURL(login)
    await email.fill('test@example.com')
    await password.fill('isolated example')
    await button.click()
    await p.waitForURL(origin + '/admin')
    await p.getByText('ok', { exact: true }).waitFor()
    const start = p.getByRole('button', { name: 'Start simulation', exact: true })
    await start.waitFor()
    assert.deepEqual(await p.locator('.account-stats dd').allTextContents(), ['1', '—', '0', '0'])
    assert.equal(await p.locator('.account-grid .badge').textContent(), 'disabled')
    for (const width of [390, 1440]) {
      await p.setViewportSize({ width, height: 900 })
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width)
    }
    await start.click()
    await p.getByText('Cancel', { exact: true }).click()
    assert.equal(starts, 0)
    await start.click()
    await p.getByText('Confirm start').click()
    await p.getByRole('alert').filter({ hasText: 'denied' }).waitFor()
    simulatorStatus = 200
    await start.click()
    await p.getByText('Confirm start').click()
    await p.getByText('The server confirmed', { exact: false }).waitFor()
    assert.equal(starts, 2)
    assert.equal(checks, 1)
    assert.ok(await start.isDisabled())
  })
  assert.deepEqual(errors, [])
})
