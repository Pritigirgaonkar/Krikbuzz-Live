// Store projected cricket fields, never API requests, headers, or whole responses.
const cacheName = 'krikbuzz-scorecards-v1'
const maxCards = 15
const validId = id => /^(demo|[a-f\d]{24})$/i.test(id)
const path = id => '/__scorecards/' + id
const pick = (value, fields) => Object.fromEntries(fields.split(' ')
  .filter(key => ['string', 'number', 'boolean'].includes(typeof value?.[key]))
  .map(key => [key, value[key]]))

export function publicScorecard(match, balls) {
  const team = value => pick(value, 'name shortName providerTeamId')
  return {
    savedAt: new Date().toISOString(),
    match: {
      ...pick(match, 'id title matchType status isDemo currentInnings result updatedAt'),
      teamA: team(match.teamA),
      teamB: team(match.teamB),
      innings: match.innings.map(row => ({
        ...pick(row, 'inningsNumber battingTeam'),
        score: pick(row.score, 'runs wickets legalBalls')
      }))
    },
    balls: balls.map(ball => pick(ball,
      'seq innings over ballInOver batter bowler runs batterRuns extras extraType isLegal isWicket wicketType'))
  }
}

let pending = Promise.resolve()
export function saveScorecard(match, balls) {
  if (!validId(match.id) || !match.innings?.length || !navigator.onLine || !window.caches) return
  const snapshot = publicScorecard(match, balls)
  // Serialize live updates and keep the newest version of each viewed match.
  pending = pending.then(async () => {
    const cache = await caches.open(cacheName)
    await cache.put(path(match.id), Response.json(snapshot))
    const keys = await cache.keys()
    for (const old of keys.slice(0, Math.max(0, keys.length - maxCards))) await cache.delete(old)
  }).catch(() => { /* Storage can be disabled or full. Live scores still work. */ })
}

export async function savedScores(id) {
  await pending
  const cache = await caches.open(cacheName)
  if (id) {
    const hit = validId(id) && await cache.match(path(id.toLowerCase()))
    return hit ? [await hit.json()] : []
  }
  const rows = await Promise.all((await cache.matchAll()).map(response => response.json()))
  return rows.sort((a, b) => b.savedAt.localeCompare(a.savedAt))
}
