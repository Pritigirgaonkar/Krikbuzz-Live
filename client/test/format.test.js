import test from 'node:test'
import assert from 'node:assert/strict'
import { competition, fixtureDate, formatOvers, formatType, ordered, delivery, scoresFor, venueName } from '../src/utils/match.js'

test('TBC venue and team placeholders preserve actual tournament and round information', () => {
  assert.equal(venueName('TBC, TBC'), 'Venue to be confirmed')
  assert.equal(venueName('TBD, Mumbai'), 'Mumbai')
  assert.equal(competition({ title: 'Tbc vs Tbc, Final, Cup' }), 'Final, Cup')
})

test('score mapping preserves zero, rejects missing totals and handles multiple innings', () => {
  const team = { name: 'Tests' }
  const match = { innings: [undefined, 0, 11].map(runs => ({
    battingTeam: team.name, score: { runs, wickets: 0, legalBalls: 11 }
  })) }
  assert.deepEqual(scoresFor(match, team), [{ total: '0/0', overs: '1.5' }, { total: '11/0', overs: '1.5' }])
  assert.deepEqual(scoresFor(match, { name: 'Other' }), [])
  assert.equal(formatOvers(12), '2.0')
  assert.equal(formatOvers(-1), null)
})

test('legacy innings labels match complete team names without guessing ambiguous scores', () => {
  const team = { name: 'Test Side' }
  const match = { provider: 'cricketdata', status: 'completed', innings: [
    'test  side Inning 1', 'Test Side Innings 2', 'Test Side Women Inning 1',
    'Test Side,Other Inning 1', null
  ].map((battingTeam, runs) => ({ battingTeam, score: { runs, wickets: 1, legalBalls: 6 } })) }
  assert.deepEqual(scoresFor(match, team).map(s => s.total), ['0/1', '1/1'])
  assert.deepEqual(scoresFor(match, { name: 'Other' }), [])
})

test('IST date rollover, chronological fixtures, reverse results and unknown dates last', () => {
  const rows = [null, '2026-03-01', '2026-02-28'].map((matchDate, id) => ({ id: String(id), matchDate, status: 'upcoming' }))
  assert.deepEqual(ordered(rows, 'upcoming', Date.parse('2026-02-01')).map(m => m.id), ['2', '1'])
  assert.deepEqual(ordered(rows.map(m => ({ ...m, status: 'completed', providerStatus: 'Finished' })),
    'completed', Date.parse('2026-04-01')).map(m => m.id), ['1', '2', '0'])
  assert.equal(fixtureDate(null), null)
  assert.equal(fixtureDate('2026-03-01T20:00:00Z').date, '02 Mar 2026')
})

test('future fixtures only, strictly after the UTC boundary, deduplicated by provider ID', () => {
  const now = Date.parse('2026-12-23T12:00:00Z')
  const rows = ['2018-01-01', '2018-10-14', 'invalid', null, undefined, '2027-02-30',
    '2026-12-23T17:30:00+05:30', '2026-12-23 12:00:01', '2027-01-01T22:00:00Z']
    .map((matchDate, i) => ({ status: 'upcoming', provider: 'sportmonks', id: String(i), providerMatchId: i + 1, matchDate }))
  rows.push({ ...rows[8], id: 'duplicate' }, { ...rows[8], id: 'other', provider: 'cricketdata' })
  assert.deepEqual(ordered(rows, 'upcoming', now).map(m => m.id), ['7', '8', 'other'])
  assert.deepEqual(ordered(rows, 'completed', now), [])
  assert.equal(fixtureDate('2027-02-30'), null)
  assert.deepEqual(['odi', 'T-20', 't20i', 'Test Match'].map(formatType), ['ODI', 'T20', 'T20I', 'TEST'])
})

test('live needs provider evidence and a current start, terminal results cannot be inferred', () => {
  const now = Date.parse('2026-12-23T12:00:00Z')
  const m = { id: '1', status: 'live', providerStatus: '1st Innings', matchType: 'T20I', matchDate: '2026-12-23T10:00:00Z' }
  assert.deepEqual(ordered([m], 'live', now), [m])
  const interval = { ...m, providerStatus: 'Innings Break', providerLive: true }
  assert.deepEqual(ordered([interval], 'live', now), [interval])
  const final = { ...interval, status: 'completed', providerStatus: 'Finished' }
  assert.deepEqual(ordered([final], 'live', now), [])
  assert.deepEqual(ordered([final], 'completed', now), [final])
  for (const change of [{ matchDate: '2019-09-15' }, { matchDate: '2026-12-23T14:00:00Z' },
    { matchDate: null }, { providerStatus: 'NS' }, { providerStatus: 'Finished' }, { isDemo: true },
    { providerStatus: undefined }, { providerStatus: 'Postponed' }]) {
    assert.deepEqual(ordered([{ ...m, ...change }], 'live', now), [])
  }
  assert.deepEqual(ordered([{ ...m, status: 'completed' }], 'completed', now), [])
  assert.equal(ordered([{ ...m, status: 'completed', providerStatus: 'Finished' }], 'completed', now).length, 1)
})

test('delivery colors distinguish extras, wickets and boundaries', () => {
  assert.deepEqual([0, 1, 2, 4, 6].map(runs => delivery({ runs })[1]), ['dot', 'run', 'run', 'four', 'six'])
  assert.equal(delivery({ runs: 1, extras: 1, extraType: 'wide' })[0], 'Wd')
  assert.equal(delivery({ runs: 0, isWicket: true })[0], 'W')
})
