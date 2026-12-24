import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import { matchStats, predictionWindow } from '../src/utils/predictions.js'

const id = '123456789012345678901234'
const match = {
  id, status: 'live', provider: 'sportmonks', providerMatchId: '101', providerStatus: '1st Innings',
  seriesName: 'Isolated test fixture', currentInnings: 1, matchType: 'T20',
  teamA: { name: 'India', shortName: 'IND' }, teamB: { name: 'Australia', shortName: 'AUS' },
  matchDate: new Date(Date.now() - 60000).toISOString(), updatedAt: new Date().toISOString(),
  innings: [{ inningsNumber: 1, battingTeam: 'India', score: { legalBalls: 32, runs: 41, wickets: 1 } }]
}
const history = [10, 3, 0, 0].map((points, over) => ({
  innings: 1, over, points, bucket: '6-10', isScored: over < 3,
  actualRuns: [8, 12, 2][over], settlementStatus: over < 3 ? 'settled' : 'pending'
}))
history[2].bucket = '11+'

test('prediction window respects a wide opening an over and settled match statistics', () => {
  const play = { verified: true, inning: { score: { legalBalls: 6, wickets: 0 } } }
  assert.equal(predictionWindow(match, play, { data: [{ innings: 1, over: 1, isLegal: false }] }).over, 2)
  assert.equal(predictionWindow(match, { ...play, verified: false }, { data: [] }).over, undefined)
  assert.deepEqual(matchStats(history), { total: 4, correct: 1, accuracy: '33.3%', points: 13 })
  assert.equal(matchStats([{ ...history[0], points: undefined }]), null)
})

test('match predictions in Edge with intercepted requests only', { timeout: 120000 }, async t => {
  const vite = await createServer({
    mode: 'test', envFile: false, cacheDir: 'node_modules/.vite-predictions-test',
    server: { host: '127.0.0.1', port: 5321, hmr: false },
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('http://127.0.0.1:49229') }
  })
  t.after(() => vite.close())
  await vite.listen()
  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
  const browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN }
    : { channel: process.platform === 'win32' ? 'msedge' : 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  page.setDefaultTimeout(16000)
  page.setDefaultNavigationTimeout(45000)
  const user = { id: 'mock-user', role: 'fan', name: 'Test Fan', email: 'fan@example.test' }
  const claims = Buffer.from(JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + 600 })).toString('base64url')
  const token = 'mock.' + claims + '.test'
  const leaderboard = [1, 2, 2, 4].map((rank, i) => ({
    rank, user: i === 3 ? user : { id: 'fan' + i, name: 'Fan ' + i }, totalPoints: [30, 20, 20, 13][i]
  }))
  const hold = Promise.withResolvers(), submit = Promise.withResolvers()
  let mode = 'loading', posts = 0, fixture = match
  const failures = []
  page.on('pageerror', e => failures.push(e.name))
  await page.route('**/*', async route => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin === origin && req.method() === 'GET') return route.continue()
    if (url.origin !== 'http://127.0.0.1:49229') return route.abort()
    const reply = (json, status = 200) => route.fulfill({ json, status })
    if (url.pathname === '/api/auth/login') return reply({ user, token })
    if (url.pathname === '/api/leaderboard') return reply({ leaderboard })
    if (url.pathname === '/api/matches') return reply({
      matches: [fixture], liveFeed: { state: 'ready', activeIds: ['101'] }
    })
    const base = '/api/matches/' + fixture.id
    if (url.pathname === base + '/balls') return reply({ balls: [{ seq: 32, innings: 1, over: 5, ballInOver: 2, runs: 1 }] })
    if (url.pathname === base + '/chat') return reply({ messages: [] })
    if (req.headers().authorization !== 'Bearer ' + token) {
      failures.push('Missing authorization')
      return reply({}, 401)
    }
    if (url.pathname === base + '/leaderboard') {
      if (mode === 'board-error') return reply({}, 503)
      return reply({ leaderboard: mode === 'board-empty' ? [] : leaderboard })
    }
    if (url.pathname === '/api/predictions/me/stats') return reply({ stats: {
      totalPredictions: 4, correctPredictions: 1, settledPredictions: 3, points: 13, accuracy: 33.33
    } })
    if (url.pathname === '/api/predictions/me') return reply({
      predictions: history.map((row, i) => ({ ...row, match: id, _id: 'row' + i }))
    })
    if (url.pathname === base + '/predictions/me') {
      if (mode === 'loading') await hold.promise
      if (mode === 'error') return reply({}, 503)
      return reply({ predictions: mode === 'empty' ? [] : history })
    }
    if (url.pathname === base + '/predictions' && req.method() === 'POST') {
      posts++
      const pick = req.postDataJSON()
      assert.deepEqual(pick, { innings: 1, over: 6, bucket: '6-10' })
      if (mode === 'duplicate') return reply({ message: 'You have already submitted a prediction for this over.' }, 409)
      if (mode === 'locked') return reply({ message: 'This over has already started.' }, 409)
      if (mode === 'expired') return reply({}, 401)
      await submit.promise
      return reply({ prediction: { ...pick, id: 'test', isScored: false, points: 0, settlementStatus: 'pending' } }, 201)
    }
    failures.push(url.pathname)
    return route.abort()
  })
  const url = origin + '/matches/' + id + '#predictions'
  const see = text => page.getByText(text, { exact: false }).first().waitFor()
  const option = page.locator('.picks-options button').nth(1)
  const send = page.locator('.picks-card .btn')
  await page.goto(origin + '/my-predictions')
  await page.waitForURL(origin + '/login')
  await page.goto(origin + '/matches/' + id)
  await page.locator('#match-tab-Predictions').click()
  await page.getByText('Login to Predict').click()
  await page.getByLabel('Email address').fill(user.email)
  await page.locator('#password').fill('isolated-test')
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
  await page.waitForURL(url)
  await page.locator('.picks .skeleton').first().waitFor()
  hold.resolve()
  await see('33.3%')
  assert.equal(await page.locator('.picks-stats dd').last().textContent(), '13')
  assert.deepEqual(await page.locator('.picks-history .pick-status').allTextContents(), ['Correct', 'Adjacent', 'Incorrect', 'Pending'])
  assert.ok(await send.isDisabled())
  await option.click()
  assert.equal(await option.getAttribute('aria-pressed'), 'true')
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.evaluate(async () => { await document.fonts.ready; window.scrollTo({ top: 0, behavior: 'instant' }) })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    if (process.env.PICKS_PREVIEW) await page.screenshot({ path: process.env.PICKS_PREVIEW + width + '.png', fullPage: true })
  }
  await send.evaluate(button => { button.click(); button.click() })
  await see('Submitting…')
  assert.ok(await send.isDisabled())
  assert.equal(await page.locator('.pick-success').count(), 0)
  submit.resolve()
  await see('Prediction confirmed for over 7')
  assert.equal(posts, 1)
  assert.equal(await page.locator('.picks-history tbody tr').count(), 5)
  assert.ok(await option.isDisabled())
  for (const [state, message] of [['duplicate', 'already submitted'], ['locked', 'Predictions are locked']]) {
    mode = state
    await page.reload()
    await option.click()
    await send.click()
    await see(message)
    assert.ok(await send.isDisabled())
  }
  mode = 'error'
  await page.reload()
  await see('Feed temporarily unavailable')
  mode = 'empty'
  await page.locator('.picks .retry').click()
  await see('No predictions for this match yet')
  mode = 'normal'
  for (const [state, message] of [['completed', 'Predictions are closed'], ['upcoming', 'Predictions will open when the match starts.']]) {
    fixture = { ...match, status: state }
    await page.reload()
    await see(message)
    await see('33.3%')
    assert.equal(await send.count(), 0)
  }
  await t.test('match rankings require authorization and handle errors, empty results and ties', async () => {
    mode = 'board-error'
    await page.locator('#match-tab-Match-Leaderboard').click()
    await see('Feed temporarily unavailable')
    mode = 'board-empty'
    await page.locator('.ranking-board .retry').click()
    await see('No ranked predictors yet')
    mode = 'normal'
    await page.locator('#match-tab-Overview').click()
    await page.locator('#match-tab-Match-Leaderboard').click()
    await see('Your rank #4')
    assert.equal(await page.locator('.rank-self td').last().textContent(), '13')
    assert.deepEqual(await page.locator('.ranking-board tbody td:first-child').allTextContents(), ['#1', '#2', '#2', '#4'])
  })
  await t.test('global podium and protected personal history on mobile and desktop', async () => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.locator('#menu a[href="/leaderboard"]').click()
    await see('Your rank #4')
    assert.equal(await page.locator('.podium .place').count(), 3)
    assert.equal(await page.locator('.ranking-board tbody tr').count(), 4)
    await page.setViewportSize({ width: 390, height: 844 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
    await page.locator('.toggle').click()
    await page.locator('#menu a[href="/my-predictions"]').click()
    await page.waitForURL(origin + '/my-predictions')
    await page.reload()
    await see('33.33%')
    await page.locator('.picks-history a').first().waitFor()
    assert.equal(await page.locator('.picks-history a').first().getAttribute('href'), '/matches/' + id + '#predictions')
    for (const [name, count] of [['Pending', 1], ['Settled', 3], ['All', 4]]) {
      await page.getByRole('button', { name, exact: true }).click()
      assert.equal(await page.locator('.picks-history tbody tr').count(), count)
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  })
  fixture = { ...match, id: 'demo', isDemo: true }
  await page.goto(origin + '/matches/demo#predictions')
  await see('Demo predictions')
  mode = 'expired'
  await option.click()
  await send.click()
  await see('Your session ended')
  await see('Login to Predict')
  assert.deepEqual(failures, [])
})
