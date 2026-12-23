import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'

test('Signup in Edge with isolated responses', { timeout: 90000 }, async t => {
  const api = 'http://127.0.0.1:49201'
  const vite = await createServer({
    mode: 'test', envFile: false, cacheDir: 'node_modules/.vite-signup-test',
    server: { host: '127.0.0.1', port: 5310, hmr: false },
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify(api) }
  })
  t.after(() => vite.close())
  await vite.listen()
  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
  const browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN }
    : { channel: process.platform === 'win32' ? 'msedge' : 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(15000)
  const started = Promise.withResolvers(), release = Promise.withResolvers()
  let count = 0, mode = 400
  const errors = []
  page.on('pageerror', e => errors.push(e.name))
  await page.routeWebSocket('**/ws/feed', () => {})
  await page.route('**/*', async route => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin === origin && req.method() === 'GET') return route.continue()
    if (url.origin !== api) return route.abort()
    if (url.pathname === '/api/matches') return route.fulfill({ json: { matches: [] } })
    if (url.pathname === '/api/leaderboard') return route.fulfill({ json: { leaderboard: [] } })
    if (url.pathname !== '/api/auth/signup') return route.abort()
    count++
    const body = req.postDataJSON()
    assert.equal(req.method(), 'POST')
    assert.deepEqual(Object.keys(body).sort(), ['email', 'name', 'password'])
    assert.equal(body.name, 'Test Fan')
    assert.equal(body.email, 'signup@example.com')
    assert.ok(body.password === 'Example123')
    assert.ok(!req.headers().authorization)
    if (mode === 'network') return route.abort('connectionrefused')
    if (mode === 'timeout') return
    if (mode === 503) return route.fulfill({ status: 503, json: {
      status: 'degraded', message: 'Database temporarily unavailable.'
    } })
    if (typeof mode === 'number') return route.fulfill({ status: mode, json: {
      message: mode === 400 ? 'Email already registered' : 'Error'
    } })
    const user = { id: 'test-id', name: body.name, email: body.email, role: mode }
    const payload = Buffer.from(JSON.stringify({ id: user.id, role: mode, exp: Math.floor(Date.now() / 1000) + 600 })).toString('base64url')
    if (mode === 'fan') {
      started.resolve()
      await release.promise
    }
    return route.fulfill({ status: 201, json: { user, token: 'mock.' + payload + '.test' } })
  })
  const name = page.locator('#name'), email = page.locator('#email')
  const password = page.locator('#password'), confirm = page.locator('#confirm')
  const submit = page.getByRole('button', { name: 'Create Account' })
  const heading = page.getByRole('heading', { name: 'Create Your Account' })
  await page.goto(origin + '/signup')
  await heading.waitFor()
  await page.evaluate(() => document.fonts.ready)

  await t.test('responsive card, original logos and reduced viewport', async () => {
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 880 })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
      assert.equal(await page.locator('.auth-stadium').isVisible(), width >= 1024)
      assert.equal(await page.locator('.auth-mobile').isVisible(), width < 1024)
      assert.equal(await page.locator('.logo:visible img[src="/images/mark.svg"]').count(), 2)
      assert.equal(await page.locator('header [aria-current=page]').innerText(), 'Sign Up')
      assert.ok((await submit.boundingBox()).height >= 44)
      assert.equal(await page.locator('input').count(), 4)
    }
    await page.setViewportSize({ width: 320, height: 365 })
    await confirm.focus()
    await submit.scrollIntoViewIfNeeded()
    const bounds = await submit.boundingBox()
    assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 366)
    await page.setViewportSize({ width: 1440, height: 900 })
  })

  await t.test('Home, Signup and Login navigation', async () => {
    await page.getByText('Back to Home').click()
    await page.locator('header a[href="/signup"]').click()
    await heading.waitFor()
    await page.getByRole('link', { name: 'Sign In' }).click()
    await page.getByText('Welcome Back!').waitFor()
    await page.getByText('Create an Account').click()
    await heading.waitFor()
  })

  await t.test('required fields, name, email, password strength, byte limit and mismatch', async () => {
    await submit.click()
    assert.equal(await page.getByRole('alert').count(), 4)
    await name.fill('  ')
    await email.fill('bad@example')
    await confirm.fill('wrong')
    for (const value of ['short1', 'abcdefgh', '12345678', 'é'.repeat(36) + '1']) {
      await password.fill(value)
      await submit.click()
      assert.equal(await page.locator('[aria-invalid=true]').count(), 4)
    }
    await name.fill('  Test Fan  ')
    await email.fill(' signup@example.com ')
    await password.fill('Example123')
    await submit.click()
    await page.getByText('Passwords do not match.').waitFor()
    assert.equal(count, 0)
  })

  await t.test('independent visibility controls', async () => {
    await confirm.fill('Example123')
    const toggle = label => page.getByRole('button', { name: label, exact: true }).click()
    await toggle('Show password')
    assert.equal(await password.getAttribute('type'), 'text')
    assert.equal(await confirm.getAttribute('type'), 'password')
    await toggle('Show password confirmation')
    await toggle('Hide password')
    assert.equal(await confirm.getAttribute('type'), 'text')
    assert.equal(await password.getAttribute('type'), 'password')
    await toggle('Hide password confirmation')
  })

  await t.test('duplicate email, network, timeout, server and unexpected role errors', async () => {
    for (const [response, message] of [[400, 'Email already registered'], ['network', 'Unable to connect'],
      ['timeout', 'timed out'], [429, 'Too many'], [503, 'This attempt did not create an account'],
      [500, 'temporarily unavailable'], ['admin', 'temporarily unavailable']]) {
      mode = response
      const before = count
      await submit.click()
      await page.getByRole('alert').filter({ hasText: message }).waitFor()
      await submit.waitFor()
      assert.equal(count, before + 1)
      if (mode === 400) assert.equal(await email.getAttribute('aria-invalid'), 'true')
      assert.equal(page.url(), origin + '/signup')
    }
  })

  await t.test('Enter submits once, payload excludes confirmation and role, fan session survives refresh', async () => {
    mode = 'fan'
    const before = count
    await confirm.press('Enter')
    await started.promise
    assert.ok(await page.locator('button[type=submit]').isDisabled())
    await page.locator('form').evaluate(form => form.requestSubmit())
    release.resolve()
    const signOut = page.locator('header button').filter({ hasText: 'Sign Out' })
    await signOut.waitFor()
    assert.equal(page.url(), origin + '/')
    assert.equal(count, before + 1)
    await page.reload()
    await signOut.waitFor()
    assert.equal(await page.evaluate(() => JSON.parse(sessionStorage.getItem('krikbuzz.session')).user.role), 'fan')
  })
  assert.deepEqual(errors, [])
})
