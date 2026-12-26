import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'

test('Fan Chat and Ask AI use isolated match-scoped requests', { timeout: 100000 }, async t => {
  const api = 'http://127.0.0.1:49239'
  const vite = await createServer({
    mode: 'test', envFile: false, cacheDir: 'node_modules/.vite-conversation-test',
    server: { host: '127.0.0.1', port: 5328, hmr: false },
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify(api) }
  })
  t.after(() => vite.close())
  await vite.listen()
  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
  const browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN }
    : { channel: process.platform === 'win32' ? 'msedge' : 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(18000)
  page.setDefaultNavigationTimeout(45000)
  const id = '123456789012345678901234'
  const user = { id: 'test', role: 'fan', name: 'Test fan', email: 'test@example.com' }
  const token = 'mock.' + Buffer.from(JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + 600 })).toString('base64url') + '.test'
  const match = { id, status: 'completed', teamA: { name: 'India' }, teamB: { name: 'Australia' } }
  const approved = { _id: 'first', text: 'Approved text', moderationStatus: 'approved', user, createdAt: new Date().toISOString() }
  const gate = Promise.withResolvers()
  const errors = []
  const questions = []
  let mode = 'hold', count = 0
  page.on('pageerror', err => errors.push(err.name))
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === origin && request.method() === 'GET') return route.continue()
    if (url.origin !== api) return route.abort()
    const reply = (json, status = 200) => route.fulfill({ json, status })
    if (url.pathname === '/api/matches') return reply({ matches: [match, { ...match, id: 'demo', isDemo: true }] })
    if (url.pathname === '/api/auth/login') return reply({ user, token })
    if (url.pathname.endsWith('/balls')) return reply({ balls: [] })
    if (request.method() === 'GET' && url.pathname.endsWith('/chat')) {
      return reply({ messages: url.pathname.includes(id) ? [approved, { ...approved, _id: 'other', text: 'Hidden', moderationStatus: 'blocked' }] : [] })
    }
    if (request.method() !== 'POST' || request.headers().authorization !== 'Bearer ' + token) {
      errors.push('unexpected request or authentication')
      return route.abort()
    }
    const body = request.postDataJSON()
    if (url.pathname === '/api/matches/' + id + '/chat') {
      count++
      if (body.text !== 'Test message') errors.push('chat payload')
      if (mode === 'hold') await gate.promise
      if (mode === 'reject') return reply({}, 422)
      if (mode === 'limit') return reply({}, 429)
      return reply({ chat: { ...approved, _id: undefined, id: 'second', text: body.text } }, 201)
    }
    if (url.pathname === '/api/matches/' + id + '/ask') {
      questions.push(body.question)
      if (!body.question) errors.push('question payload')
      if (mode === 'timeout') return
      if (mode === 'unavailable') return reply({}, 503)
      return reply({ answer: 'Answer from the isolated API' })
    }
    errors.push('wrong match')
    return route.abort()
  })
  const path = origin + '/matches/' + id
  const see = text => page.getByText(text, { exact: false }).first().waitFor()
  await page.goto(path + '#chat')
  await see('Approved text')
  assert.equal(await page.locator('.md-message').count(), 1)
  await see('Test fan')
  await see('IST')
  await page.getByText('Log in to chat').click()
  await page.getByLabel('Email address').fill(user.email)
  await page.locator('#password').fill('isolated-test')
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
  await page.waitForURL(path + '#chat')
  const field = page.locator('.conversation textarea')
  const send = page.locator('.conversation form .btn')
  await field.fill('a'.repeat(501))
  assert.equal((await field.inputValue()).length, 500)
  await field.fill('Test message')
  await send.click()
  await see('Sending…')
  assert.equal(await page.locator('.md-message').count(), 1)
  gate.resolve()
  await see('Test message')
  await page.locator('.md-message').nth(1).waitFor()
  assert.equal(count, 1)
  mode = 'reject'
  await field.fill('Test message')
  await send.click()
  await see('Moderation rejected')
  mode = 'limit'
  await send.click()
  await see('Limit reached')
  assert.ok(await send.isDisabled())
  assert.equal(await page.locator('.md-message').count(), 2)
  await page.evaluate(() => {
    for (const key of ['SpeechRecognition', 'webkitSpeechRecognition', 'speechSynthesis'])
      Object.defineProperty(window, key, { configurable: true, writable: true, value: undefined })
  })
  await page.locator('#match-tab-Ask-AI').click()
  const button = name => page.getByRole('button', { name, exact: true })
  await see('Voice input unavailable')
  assert.ok(await button('Voice input').isDisabled())
  await page.locator('.suggestions button').first().click()
  mode = 'unavailable'
  await send.click()
  await see('Gemini is temporarily unavailable')
  mode = 'timeout'
  await send.click()
  await see('Asking…')
  await see('timed out')
  mode = 'ok'
  await send.click()
  await see('Answer from the isolated API')
  assert.equal(await page.locator('.conversation article').count(), 1)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await page.locator('#match-tab-Fan-Chat').click()
  await page.evaluate(() => {
    window.starts = window.aborts = window.cancels = 0
    window.webkitSpeechRecognition = class {
      start() { window.starts++; window.mic = this; this.onstart() }
      stop() { this.onend() }
      abort() { window.aborts++; this.onend() }
    }
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      configurable: true, value: class { constructor(text) { this.text = text } }
    })
    window.speechSynthesis = {
      speak(utterance) { window.spoken = utterance.text },
      cancel() { window.cancels++ }
    }
  })
  await page.locator('#match-tab-Ask-AI').click()
  await see('Answer from the isolated API')
  await t.test('dictation is opt-in, editable and requires explicit confirmation', async () => {
    const before = questions.length
    assert.equal(await page.evaluate(() => window.starts), 0)
    await field.fill('Who')
    await button('Voice input').click()
    await see('Listening…')
    assert.ok(await send.isDisabled())
    await page.evaluate(() => window.mic.onresult({ results: [[{ transcript: ' won? ' }]] }))
    await button('Stop listening').click()
    await see('Voice input ready')
    assert.equal(await field.inputValue(), 'Who won?')
    assert.equal(questions.length, before)
    await field.fill('Who won this match?')
    await send.click()
    await page.locator('.conversation article').nth(1).waitFor()
    assert.deepEqual(questions.slice(before), ['Who won this match?'])
  })
  await t.test('permission, recognition and empty input errors preserve the draft and enforce the cap', async () => {
    await field.fill('Draft')
    for (const [error, message] of [['not-allowed', 'Microphone permission denied'], ['network', 'Voice input failed']]) {
      await button('Voice input').click()
      await page.evaluate(error => { window.mic.onerror({ error }); window.mic.onend() }, error)
      await see(message)
      assert.equal(await field.inputValue(), 'Draft')
    }
    await button('Voice input').click()
    await button('Stop listening').click()
    await see('No speech detected')
    assert.equal(await field.inputValue(), 'Draft')
    await button('Voice input').click()
    await page.evaluate(() => {
      window.mic.onresult({ results: [[{ transcript: 'x'.repeat(505) }]] })
      window.mic.onend()
    })
    await see('Voice input trimmed')
    assert.equal((await field.inputValue()).length, 500)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  })
  await t.test('answer playback uses response text and tab changes cancel active speech or microphone', async () => {
    await button('Listen').first().click()
    assert.equal(await page.evaluate(() => window.spoken), 'Answer from the isolated API')
    await button('Stop').click()
    await button('Listen').first().click()
    await page.locator('#match-tab-Fan-Chat').click()
    assert.equal(await page.evaluate(() => window.cancels), 2)
    await page.evaluate(() => {
      window.SpeechRecognition = window.webkitSpeechRecognition
      window.webkitSpeechRecognition = undefined
    })
    await page.locator('#match-tab-Ask-AI').click()
    await button('Voice input').click()
    await page.locator('#match-tab-Fan-Chat').click()
    assert.equal(await page.evaluate(() => window.aborts), 1)
  })
  await page.goto(origin + '/matches/demo#ask')
  await see('No questions yet.')
  assert.deepEqual(errors, [])
})
