import test from 'node:test'
import assert from 'node:assert/strict'
import { scorecard } from '../src/utils/scorecard.js'

function ball(seq, ballInOver, batterRuns, extraType = 'none', extras = 0, change = {}) {
  return { seq, innings: 1, over: 0, ballInOver, batter: 'A', bowler: 'B', batterRuns,
    runs: batterRuns + extras, isLegal: !['wide', 'no-ball'].includes(extraType),
    extraType, extras, isWicket: false, ...change }
}

const innings = { inningsNumber: 1, score: { runs: 19, wickets: 1, legalBalls: 6 } }
const rows = [ball(1, 1, 0, 'wide', 2), ball(2, 1, 4, 'no-ball', 1),
  ball(3, 1, 0, 'bye', 3), ball(4, 2, 0, 'leg-bye', 1), ball(5, 3, 6),
  ball(6, 4, 2), ball(7, 5, 0), ball(8, 6, 0, 'none', 0, { isWicket: true, wicketType: 'caught' })]

test('reconcile illegal balls, batter runs, extras, wickets and rates', () => {
  const card = scorecard(innings, rows)
  assert.deepEqual(card.extras, { wide: 2, 'no-ball': 1, bye: 3, 'leg-bye': 1 })
  assert.deepEqual(card.batters[0], { name: 'A', runs: 12, balls: 7, fours: 1, sixes: 1,
    strikeRate: '171.43', dismissal: 'caught · B' })
  assert.deepEqual(card.bowlers[0], { name: 'B', runs: 15, balls: 6, wickets: 1,
    maidens: 0, economy: '15.00', overs: '1.0' })
  assert.deepEqual(card.falls, [{ runs: 19, wicket: 1, label: 'A', overs: '1.0' }])
})

test('a run-out cannot identify the dismissed player or credit the bowler', () => {
  const result = scorecard(innings, rows.map(b => b.isWicket ? { ...b, wicketType: 'run-out' } : b))
  assert.equal(result.bowlers[0].wickets, 0)
  assert.equal(result.batters[0].dismissal, 'Dismissal unconfirmed')
  assert.equal(result.falls[0].label, 'run-out')
})

test('separate innings, completed maiden with byes, incomplete over and not out', () => {
  const second = { inningsNumber: 2, score: { runs: 3, wickets: 0, legalBalls: 7 } }
  const events = Array.from({ length: 7 }, (_, i) => ({
    ...ball(i + 9, i % 6 + 1, 0, i === 2 ? 'bye' : 'none', i === 2 ? 3 : 0),
    innings: 2, over: Math.floor(i / 6)
  }))
  const card = scorecard(second, rows.concat(events))
  assert.equal(card.bowlers[0].maidens, 1)
  assert.equal(card.bowlers[0].overs, '1.1')
  assert.equal(card.batters[0].dismissal, 'Not out')
  assert.equal(card.bowlers[0].economy, '0.00')
})

test('inconsistent, incomplete or ambiguous deliveries cannot produce invented figures', () => {
  for (const events of [[], rows.slice(1), [...rows, rows[7]], rows.map(b => ({ ...b, batterRuns: undefined })),
    rows.map(b => ({ ...b, isLegal: true })), rows.map(b => ({ ...b, seq: 1 }))]) {
    assert.equal(scorecard(innings, events), null)
  }
  assert.equal(scorecard(innings, rows, true).batters.length, 0)
  assert.equal(scorecard(innings, rows.map(b => ({ ...b, bowler: '' }))).bowlers.length, 0)
})
