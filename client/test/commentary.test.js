import test from 'node:test'
import assert from 'node:assert/strict'
import { describeBall, overSummary, timeline } from '../src/utils/commentary.js'

const dot = { innings: 1, over: 0, ballInOver: 1, runs: 0, batterRuns: 0, extras: 0,
  extraType: 'none', isWicket: false, isLegal: true }
const wide = { ...dot, isLegal: false, extraType: 'wide', runs: 1, extras: 1 }
const six = Array.from({ length: 6 }, (_, i) => ({ ...dot, seq: i + 2, ballInOver: i + 1 }))

test('sequence deduplication preserves an illegal and legal ball at the same position', () => {
  const { events, incomplete } = timeline([six[0], { ...wide, seq: 1 }, ...six, null])
  assert.equal(incomplete, true)
  assert.deepEqual(events.map(e => e.seq), [7, 6, 5, 4, 3, 2, 1])
  assert.equal(overSummary(events), '1 run · 0 wickets')
  assert.equal(overSummary(events.slice(1)), null)
  assert.equal(overSummary(events.filter(e => e.seq !== 4)), null)
})

test('only batter boundaries count, including off a no-ball', () => {
  const nb = describeBall({ ...wide, extraType: 'no-ball', batterRuns: 6, runs: 7 })
  assert.equal(nb.boundary && nb.extra, true)
  assert.equal(nb.mark, 'Nb')
  assert.match(nb.text, /SIX.*No-ball.*7 runs total/)
  assert.equal(describeBall({ ...dot, extraType: 'bye', extras: 4, runs: 4 }).boundary, false)
  assert.equal(describeBall({ ...wide, extras: 5, runs: 5 }).tone, 'extra')
})

test('wickets retain extra details and missing values do not invent outcomes', () => {
  const result = describeBall({ ...wide, isWicket: true, wicketType: 'stumped', commentary: 'Unverified description' })
  assert.equal(result.tone, 'wicket')
  assert.match(result.text, /stumped.*Wide/)
  assert.doesNotMatch(result.text, /Unverified/)
  assert.equal(describeBall({}).text, 'Runs unavailable')
  assert.equal(describeBall(dot).text, 'Dot ball')
})
