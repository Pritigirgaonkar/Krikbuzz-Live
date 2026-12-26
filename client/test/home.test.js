// Isolated fixtures only. Exercise the existing Express app without connecting to Atlas.
import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createServer as vite } from 'vite'
import { chromium } from 'playwright-core'
import { app } from '../../server/server.js'
import { attachNative } from '../../server/sockets/native.js'
import { createRequire } from 'node:module'
import { getLiveWorker } from '../../server/services/liveSyncService.js'
import Match from '../../server/models/Match.js'
import Ball from '../../server/models/Ball.js'
import Prediction from '../../server/models/Prediction.js'
import User from '../../server/models/User.js'

const teams = [['India', 'Australia'], ['England', 'New Zealand'], ['South Africa', 'Pakistan'], ['Stars', 'Kings']]
const team = name => ({ name, shortName: name.slice(0, 3).toUpperCase() })
function example(status, i) {
  const [a, b] = status === 'upcoming' && i === 0 ? ['Tbc', 'TBC']
    : status === 'completed' && i === 0 ? ['West Indies', 'Local Club'] : teams[i]
  const offset = status === 'upcoming' ? (i + 1) * 86400000 : status === 'live' ? -60000 : -(i + 1) * 86400000
  return new Match({
    title: a + ' vs ' + b, status, teamA: team(a), teamB: b === 'Local Club'
      ? { ...team(b), imagePath: '/images/teams/missing.png' } : team(b), isDemo: i === 3,
    providerStatus: { live: 'Live', upcoming: 'NS', completed: 'Finished' }[status],
    matchType: 't20', seriesName: 'Test Series', venue: a === 'Tbc' ? '' : 'Test Ground',
    matchDate: new Date(Date.now() + offset),
    innings: status === 'upcoming' ? [] : [a, b].map((battingTeam, j) => ({
      battingTeam, inningsNumber: j + 1, score: { runs: 154 - j * 15, wickets: j + 2, legalBalls: 110 - j }
    }))
  })
}

test('home + Express routes with isolated storage, viewport, navigation, loading and failures', { timeout: 90000 }, async t => {
  const rows = ['live', 'upcoming', 'completed'].flatMap(s => [0, 1, 2].map(i => example(s, i)))
  const demo = example('live', 3)
  rows.push(demo)
  const activeIds = ['101', '102', '103']
  activeIds.forEach((id, i) => { rows[i].providerMatchId = id })
  const liveFeed = { state: 'ready', lastSuccess: new Date().toISOString(), activeIds }
  t.mock.method(getLiveWorker(), 'status', () => liveFeed)
  const users = ['Test One', 'Test Two', 'Test Three'].map(name => new User({ name }))
  t.mock.method(Match, 'find', f => ({ sort: async () => rows.filter(m => !f.status || m.status === f.status) }))
  t.mock.method(Match, 'findOne', () => ({ sort: () => ({ select: () => ({ lean: async () => demo }) }) }))
  t.mock.method(Ball, 'find', () => ({ sort: () => ({ lean: async () =>
    [0, 1, 4, 6, 1, 0].map((runs, i) => ({ seq: i + 1, runs, isWicket: i === 5, extras: Number(i === 4),
      innings: 1, over: 0, ballInOver: i + 1, batter: 'Test batter', bowler: 'Test bowler' })) }) }))
  t.mock.method(User, 'find', () => ({ select: () => ({ lean: async () => users }) }))
  t.mock.method(Prediction, 'aggregate', async () => users.map((u, i) => ({ _id: u._id, points: 36 - i })))
  const server = createServer(app)
  const { Server } = createRequire(new URL('../../server/package.json', import.meta.url))('socket.io')
  const rooms = new Server(server, { destroyUpgrade: false })
  rooms.on('connection', socket => {
    socket.on('joinMatch', id => socket.join(id))
    socket.on('leaveMatch', id => socket.leave(id))
  })
  t.after(() => rooms.close())
  const native = attachNative(server)
  t.after(() => native.close())
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const get = path => fetch(origin + '/api/matches' + path)
  const body = await (await get('')).json()
  assert.equal(body.totalMatches, 10)
  assert.equal(body.matches.at(-1).id, 'demo')
  for (const status of ['live', 'upcoming', 'completed']) {
    const group = await (await get('?status=' + status)).json()
    assert.ok(group.matches.length && group.matches.every(m => m.status === status))
  }
  assert.equal((await get('?status=invalid')).status, 400)
  const client = await vite({ mode: 'test', envFile: false, cacheDir: 'node_modules/.vite-test',
    server: { host: '127.0.0.1', port: 0, hmr: false },
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify(origin) } })
  t.after(() => client.close())
  await client.listen()
  const browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN }
    : { channel: process.platform === 'win32' ? 'msedge' : 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  let deliverySocket
  await page.routeWebSocket(/\/ws\?matchId=/, ws => { deliverySocket = ws })
  await page.route('**/api/matches/*/chat', route => route.fulfill({ json: { messages: [] } }))
  page.setDefaultTimeout(15000)
  page.setDefaultNavigationTimeout(35000)
  const errors = []
  await page.addInitScript(() => {
    const lookup = document.getElementById.bind(document)
    document.getElementById = id => {
      if (id === '') throw Error('Empty element ID')
      return lookup(id)
    }
  })
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message) })
  page.on('requestfailed', req => {
    if (req.failure()?.errorText !== 'net::ERR_ABORTED')
      console.error(new URL(req.url()).pathname, req.failure()?.errorText)
  })
  const url = 'http://127.0.0.1:' + client.httpServer.address().port
  await page.goto(url)
  const see = selector => page.locator(selector).first().waitFor()
  await see('.ball.wicket')
  await see('#live :text("Last synced")')
  rows[0].innings[0].score.runs = 161
  native.notifyHome()
  await see('#live .score:has-text("161/2")')
  rows[0].status = 'completed'
  rows[0].providerStatus = 'Finished'
  native.notifyHome()
  await see('#results .score:has-text("161/2")')
  assert.equal(await page.locator('#live article').count(), 2)
  rows[0].status = 'live'
  rows[0].providerStatus = 'Innings Break'
  rows[0].innings[0].score.runs = 154
  rows[0].updatedAt = new Date()
  rows[6].providerLive = true
  rows[7].matchType = 'ODI'
  rows[8].matchType = 'Test'
  Object.assign(liveFeed, { state: 'disabled', activeIds: [] })
  native.notifyHome()
  for (const path of ['/', '/matches']) {
    await page.goto(url + path)
    await see('#live :text("Automatic live updates paused")')
    await see('#live .badge.snapshot')
    assert.equal(await page.locator('#live time').getAttribute('datetime'), rows[0].updatedAt.toISOString())
    for (const [status, count] of [['live', 1], ['upcoming', 3], ['completed', 3]]) {
      const tab = page.locator('#live .filters button').filter({ hasText: new RegExp(status, 'i') })
      if (status === 'live') assert.equal(await tab.getAttribute('aria-pressed'), 'true')
      await tab.click()
      assert.equal(await tab.locator('span').textContent(), String(count))
      assert.equal(await page.locator('#live h2').textContent(), status.toUpperCase() + ' MATCHES')
      assert.equal(await page.locator('#live article').count(), count)
      assert.deepEqual(await page.locator('#live article .badge').allTextContents(),
        Array(count).fill(status === 'live' ? 'snapshot' : status))
    }
    if (path === '/matches') {
      await see('#menu a[href="/matches"][aria-current="page"]')
      for (const width of [390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 })
        const layout = await page.evaluate(() => [
          document.documentElement.scrollWidth,
          getComputedStyle(document.querySelector('#live .cards')).gridTemplateColumns.split(' ').length,
          [...document.querySelectorAll('.match-tile, .match-tools')].every(el => el.scrollWidth <= el.clientWidth + 1)
        ])
        console.log('Matches layout', width, layout)
        assert.deepEqual(layout, [width, width < 768 ? 1 : width < 1024 ? 2 : 3, true])
      }
      const search = page.getByRole('searchbox')
      for (const [term, count] of [['england', 1], ['Test Ground', 3], ['Test Series', 3], ['absent', 0]]) {
        await search.fill(term)
        assert.equal(await page.locator('.match-tile').count(), count)
      }
      await see('#live :text("No matches found")')
      await search.fill('')
      for (const name of ['Test', 'ODI', 'T20', 'All']) {
        await page.locator('.formats').getByText(name, { exact: true }).click()
        assert.equal(await page.locator('.match-tile').count(), name === 'All' ? 3 : 1)
      }
      await page.locator('.match-tile a').first().click()
      await see('.md-score .completed')
      assert.ok(page.url().endsWith('/matches/' + rows[6].id))
      await see('.md-players :text("Test batter")')
      await see('.match-details :text("No messages yet.")')
      assert.equal(await page.locator('.md-delivery').count(), 3)
      assert.equal(await page.locator('.md-metrics .ball').count(), 6)
      assert.equal(await page.locator('.md-tabs button').count(), 7)
      for (const width of [390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 })
        const layout = await page.evaluate(() => [
          document.documentElement.scrollWidth,
          getComputedStyle(document.querySelector('.md-grid')).gridTemplateColumns.split(' ').length
        ])
        console.log('Details layout', width, layout)
        assert.deepEqual(layout, [width, width < 768 ? 1 : width <= 1150 ? 2 : 3])
      }
      for (const tab of (await page.locator('.md-tabs button').all()).slice(1)) {
        await tab.click()
        assert.equal(await page.locator('.md-shell h2').textContent(), await tab.textContent())
      }
      await page.locator('.md-shell button').click()
      await see('.md-grid')
      await page.goBack()
      await see('#live .badge.snapshot')
    }
    await page.locator('#live .filters button').first().click()
    rows[0].status = 'completed'
    rows[0].providerStatus = 'Finished'
    native.notifyHome()
    await see('#live .notice:has-text("No live matches right now.")')
    assert.equal(await page.locator('#live article').count(), 0)
    assert.equal(await page.locator('#live h2').textContent(), 'LIVE MATCHES')
    rows[0].status = 'live'
    rows[0].providerStatus = 'Innings Break'
  }
  await page.goto(url)
  await see('#live .badge.snapshot')
  for (const [state, message] of [['stale', 'out of date'], ['unavailable', 'temporarily unavailable']]) {
    liveFeed.state = state
    liveFeed.activeIds = []
    native.notifyHome()
    await see('#live .heading:has-text("' + message + '")')
  }
  Object.assign(liveFeed, { state: 'ready', activeIds })
  native.notifyHome()
  await page.locator('#live article').nth(2).waitFor()
  await see('.podium .rank1')
  await see('#upcoming article')
  await see('#results article')
  await see('#live .crest img')
  await see('.ticker .crest img')
  await see('#upcoming .crest img')
  await see('#results img[src="/images/west-indies.svg"]')
  await see('#results .crest:text("LOC")')
  await see('#upcoming :text("Venue to be confirmed")')
  assert.equal(await page.locator('#upcoming .team:text("To Be Confirmed")').count(), 2)
  assert.equal(await page.locator('#live .meta b').first().textContent(), 'T20')
  assert.equal(await page.locator('.arena .crest img').count(), 0)
  assert.deepEqual(await page.locator('.arena-score').allInnerTexts(), ['154/2\n18.2 ov', '139/3\n18.1 ov'])
  assert.equal(await page.locator('#live article').count(), 3)
  assert.equal(await page.locator('.arena a').last().getAttribute('href'), '/matches/demo')
  assert.deepEqual(await page.locator('.podium strong').allTextContents(), ['Test Two', 'Test One', 'Test Three'])
  await page.evaluate(() => document.fonts.ready)
  await page.locator('.arena').scrollIntoViewIfNeeded()
  await page.evaluate(() => Promise.all([...document.images].map(img => img.decode())))
  for (const width of [1440, 1280, 768, 360]) {
    await page.setViewportSize({ width, height: 900 })
    await page.evaluate(() => window.scrollTo(0, 0))
    const metrics = await page.evaluate(() => {
      const columns = s => getComputedStyle(document.querySelector(s)).gridTemplateColumns.split(' ').length
      return [document.documentElement.scrollWidth, columns('#live .cards'), columns('#upcoming .fixtures')]
    })
    console.log('Viewport, content width, live columns, fixture columns:', width, ...metrics)
    assert.deepEqual(metrics, [width, width < 768 ? 1 : width < 1024 ? 2 : 3, width < 768 ? 1 : 2])
    assert.equal(await page.locator('.ticker .team-score').count(), 2)
    assert.equal(await page.locator('.arena-row').count(), 2)
    assert.ok(await page.locator('.ticker .team-score, .arena-row').evaluateAll(groups => groups.every(group => {
      const center = el => el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2
      return Math.abs(center(group.querySelector('.team, strong')) - center(group.querySelector('.score, .arena-score'))) < 1
    })))
    if (process.env.UI_PREVIEW && [360, 1440].includes(width)) {
      await page.screenshot({ path: process.env.UI_PREVIEW + '-' + width + '.jpg', fullPage: true, quality: 82 })
    }
  }
  const click = selector => page.locator(selector).first().click()
  await click('.toggle')
  await click('#menu a[href="/#upcoming"]')
  assert.ok(page.url().endsWith('#upcoming'))
  assert.equal(await page.locator('.toggle').getAttribute('aria-expanded'), 'false')
  await click('.hero-actions a')
  assert.ok(page.url().endsWith('#live'))
  await click('.filters button:text("Upcoming")')
  await see('#live .fixture')
  await click('.filters button:text("Completed")')
  await see('#live a:text("View Scorecard")')
  await click('.filters button:text("Live")')
  await see('#live .ball')
  await click('#live article a')
  await see('.md-score .live')
  await see('.md-stack :text("Predictions are closed for this innings")')
  rows[0].providerStatus = '1st Innings'
  await page.reload()
  await see('.md-stack :text("Sign in as a fan")')
  await see('text=Socket · Connected')
  const matchId = rows[0].id
  const emit = (name, fields = {}) => rooms.to(matchId).emit(name, { matchId, ...fields })
  assert.ok(deliverySocket.url().endsWith('since=6'))
  for (const seq of [8, 7, 8]) deliverySocket.send(JSON.stringify({
    matchId, type: 'ball', seq, innings: 1, over: 1, ballInOver: seq - 6, runs: 1, batter: 'Player ' + seq
  }))
  await see('.md-players :text("Player 8")')
  for (const moderationStatus of ['blocked', 'approved', 'approved']) {
    emit('newChatMessage', { moderationStatus, id: moderationStatus, text: 'Room post' })
  }
  await see('.md-message:text("Room post")')
  assert.equal(await page.locator('.md-message').count(), 1)
  rows[0].innings[0].score.runs = 156
  emit('scoreUpdate')
  await see('.md-score :text("156/2")')
  rows[0].currentInnings = 2
  emit('inningsUpdate')
  await see('.md-line :text("Innings 2")')
  rows[0].status = 'completed'
  rows[0].providerStatus = 'Finished'
  emit('matchCompleted')
  await see('.md-score .completed')
  await see('.md-score :text("India won by 17 runs.")')
  Object.assign(rows[0], { status: 'live', providerStatus: '1st Innings', currentInnings: 1 })
  rows[0].innings[0].score.runs = 154
  await page.route('**/api/matches/*/chat', route => route.fulfill({ json: { messages: [
    { _id: '1', moderationStatus: 'approved', text: 'Approved post' },
    { _id: '2', moderationStatus: 'blocked', text: 'Rejected post' }
  ] } }), { times: 1 })
  await page.goto(url + '/matches/' + rows[3].id)
  await see('.md-score :text("Match has not started yet")')
  await see('.md-message:text("Approved post")')
  assert.equal(await page.locator('.md-message').count(), 1)
  assert.equal(await page.locator('.md-score .score, .md-delivery, .md-score .demo-tag').count(), 0)
  await page.route('**/api/matches/*/balls*', route => route.fulfill({ json: { balls: [] } }), { times: 1 })
  await page.goto(url + '/matches/' + rows[6].id)
  await see('.md-score .completed')
  await see('.md-stack :text("Ball-by-ball data unavailable.")')
  await see('.md-stack :text("Predictions are closed")')
  await click('#match-tab-Ball-by-Ball-Commentary')
  await see('.bb :text("Ball-by-ball commentary unavailable.")')
  await page.route('**/api/matches/*/balls*', route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await page.reload()
  await click('#match-tab-Ball-by-Ball-Commentary')
  await click('.bb .retry')
  await see('.bb-event')
  assert.equal(await page.locator('.bb-event').count(), 6)
  await click('.bb-controls button:has-text("Wickets")')
  assert.equal(await page.locator('.bb-event').count(), 1)
  await page.route('**/api/matches', route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await page.reload()
  await click('.match-details .retry')
  await see('.md-score .completed')
  await click('header .logo')
  await click('.arena a[href="/matches/demo"]')
  await see('.md-score .demo-tag')
  await see('.md-score .snapshot')
  await see('.md-delivery')
  demo.updatedAt = new Date()
  demo.innings[0].score.runs = 158
  native.notifyHome()
  await see('.md-score .live')
  await see('.md-score :text("158/2")')
  await click('#match-tab-Scorecard')
  assert.equal(await page.locator('.sc .snapshot').count(), 0)
  await click('#match-tab-Ball-by-Ball-Commentary')
  await see('.bb-event')
  assert.equal(await page.locator('.bb-update :text("Live updates paused")').count(), 0)
  demo.updatedAt = new Date(Date.now() - 60000)
  native.notifyHome()
  await see('.md-score .snapshot')
  await see('.bb-update :text("Live updates paused")')
  await click('.md-back')
  await see('.matches-page')
  await page.goto(url + '/matches/unknown')
  await see('.match-details :text("Match not found.")')
  await click('header .logo')
  await see('.hero')
  const pending = Promise.withResolvers()
  let mode = 'failure'
  let requests = 0
  await page.route('**/api/matches', async route => {
    requests++
    await pending.promise
    if (mode === 'failure') return route.fulfill({ status: 503, json: {} })
    if (mode === 'empty') return route.fulfill({ json: { matches: [], liveFeed: { state: 'ready', activeIds: [] } } })
    if (mode === 'denied') return route.fulfill({ status: 401, json: {} })
    return route.continue()
  })
  await page.reload()
  await see('#live .skeleton')
  pending.resolve()
  await see('#live .retry')
  assert.equal(requests, 1)
  mode = 'ok'
  await page.locator('#live .ball').first().waitFor({ timeout: 10000 })
  assert.equal(requests, 2)
  mode = 'denied'
  await page.reload()
  await see('#live :text("requires account access")')
  mode = 'empty'
  await click('#live .retry')
  await see('#live :text("No live matches right now.")')
  mode = 'ok'
  await page.reload()
  await see('#live .ball')
  await page.route('**/api/**', route => route.abort('connectionrefused'))
  await page.reload()
  await see('.arena .retry')
  await see('.podium .retry')
  assert.equal(await page.locator('.panel, .ticker .badge, .place').count(), 0)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360)
  await page.unroute('**/api/**')
  await page.route('**/api/matches', route => route.fulfill({ json: { matches: [], liveFeed: { state: 'ready', activeIds: [] } } }))
  await page.reload()
  await see('.arena :text("Demo match unavailable")')
  await see('.ticker :text("No live matches")')
  const dashboardRequest = Promise.withResolvers()
  await page.route('**/api/matches', async route => {
    await dashboardRequest.promise
    await route.fulfill({ status: 503, json: {} })
  }, { times: 1 })
  await page.goto(url + '/matches', { waitUntil: 'domcontentloaded' })
  await see('#live .skeleton')
  dashboardRequest.resolve()
  await see('#live :text("Feed temporarily unavailable")')
  await click('#live .retry')
  for (const [tab, empty] of [['Live', 'No live matches'], ['Upcoming', 'No upcoming fixtures'], ['Completed', 'No results available']]) {
    await click('#live .filters button:has-text("' + tab + '")')
    await see('#live .notice:has-text("' + empty + '")')
  }
  await click('.toggle')
  await click('.mobile-login')
  await see('h1:text("Welcome Back!")')
  assert.ok(page.url().endsWith('/login'))
  assert.deepEqual(errors, [])
})
