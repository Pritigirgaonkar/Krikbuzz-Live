import test from 'node:test'
import assert from 'node:assert/strict'
import { build, preview } from 'vite'
import { chromium } from 'playwright-core'
import { publicScorecard } from '../src/services/savedScores.js'

const id = 'a'.repeat(24)
const match = {
  id, title: 'Stars vs Kings', status: 'completed', currentInnings: 1,
  teamA: { name: 'Stars' }, teamB: { name: 'Kings' },
  innings: [{ inningsNumber: 1, battingTeam: 'Stars', score: { runs: 4, wickets: 0, legalBalls: 1 } }]
}
const ball = { seq: 1, innings: 1, over: 0, ballInOver: 1, runs: 4, batterRuns: 4,
  batter: 'Test Batter', bowler: 'Test Bowler', isWicket: false, isLegal: true, extras: 0, extraType: 'none' }

test('offline projections exclude credentials, private fields and chat', () => {
  const card = publicScorecard({ ...match, token: 'private', user: 'private',
    teamA: { name: 'Stars', email: 'private' }, predictions: ['private'] },
  [{ ...ball, commentary: 'private', authorization: 'private' }])
  assert.ok(!JSON.stringify(card).includes('private'))
  assert.equal(card.balls[0].batter, ball.batter)
})

test('built PWA serves saved scorecards offline alongside the push worker and refreshes online',
  { timeout: 100000 }, async t => {
    const outDir = 'node_modules/.vite-offline-test'
    await build({ mode: 'test', envFile: false, logLevel: 'error', build: { outDir },
      define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/') } })
    const server = await preview({ configFile: false, build: { outDir },
      preview: { host: '127.0.0.1', port: 0 }, plugins: [{
        name: 'public-fixtures',
        configurePreviewServer({ middlewares }) {
          middlewares.use('/api', (req, res) => {
            res.setHeader('Content-Type', 'application/json')
            const url = req.url.split('?')[0]
            const data = url === '/matches' ? { matches: [match], token: 'private-marker' }
              : url.endsWith('/balls') ? { balls: [ball] } : { messages: [], user: 'private-marker' }
            res.end(JSON.stringify(data))
          })
        }
      }] })
    t.after(() => server.close())
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port
    const browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN }
      : { channel: process.platform === 'win32' ? 'msedge' : 'chrome' })
    t.after(() => browser.close())
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
    await context.routeWebSocket(/.*/, () => {})
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(15000)
    const url = origin + '/matches/' + id
    await page.goto(url)
    await page.locator('#match-tab-Scorecard').click()
    await page.getByText('Test Batter', { exact: false }).first().waitFor()
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    const scopes = await page.evaluate(async () => {
      await navigator.serviceWorker.register('/wicket-alerts/sw.js')
      await fetch('/api/private', { headers: { Authorization: 'Bearer private-marker' } })
      return (await navigator.serviceWorker.getRegistrations()).map(r => new URL(r.scope).pathname).sort()
    })
    assert.deepEqual(scopes, ['/', '/wicket-alerts/'])
    await page.waitForFunction(async () => !!await caches.match('/__scorecards/' + location.pathname.split('/').pop()))
    const keys = await page.evaluate(async () => {
      const paths = []
      for (const name of await caches.keys()) {
        const cache = await caches.open(name)
        for (const req of await cache.keys()) {
          const path = new URL(req.url).pathname
          if (req.headers.has('Authorization')) throw Error('Cached authentication header')
          if (path.startsWith('/__scorecards/') && (await (await cache.match(req)).text()).includes('private-marker'))
            throw Error('Private content cached')
          paths.push(path)
        }
      }
      return paths
    })
    assert.ok(keys.includes('/index.html'))
    assert.ok(!keys.some(path => /^\/(api|wicket-alerts)\//.test(path)))
    await context.setOffline(true)
    await page.waitForFunction(() => !navigator.onLine)
    await page.getByRole('status').filter({ hasText: 'Live updates paused' }).waitFor()
    await page.locator('.sc-totals').getByText('4/0', { exact: false }).waitFor()
    const response = await page.reload()
    assert.ok(response.fromServiceWorker())
    await page.getByText(/Last synced/).waitFor()
    await page.locator('.sc-table').getByText('Test Batter', { exact: false }).waitFor()
    await page.goto(origin + '/matches/' + 'b'.repeat(24))
    await page.getByText(/isn’t saved offline/).waitFor()
    await page.goto(origin + '/')
    await page.getByRole('link', { name: match.title }).click()
    await page.locator('.sc-totals').waitFor()
    match.innings[0].score.runs = ball.runs = ball.batterRuns = 6
    await context.setOffline(false)
    await page.locator('.md-score .score').getByText(/6\/0/).waitFor()
    await page.locator('.sc-totals').getByText(/6\/0/).waitFor()
    assert.equal(await page.getByText(/Offline · Live updates paused/).count(), 0)
    assert.deepEqual(errors, [])
  })
