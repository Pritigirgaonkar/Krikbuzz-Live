import { formatOvers } from './match.js'

const count = value => Number.isSafeInteger(value) && value >= 0
const dismissals = new Set(['caught', 'bowled', 'lbw', 'stumped', 'hit-wicket'])
const rate = (runs, balls, scale) => balls ? (runs * scale / balls).toFixed(2) : null

// A published innings total is authoritative. Never turn a replay fragment into
// a seemingly complete player table.
export function scorecard(innings, deliveries, demo = false) {
  const rows = deliveries.filter(b => b.innings === innings.inningsNumber)
  const score = innings.score
  if (!score || !rows.length) return null
  const batting = new Map()
  const bowling = new Map()
  const extras = { wide: 0, 'no-ball': 0, bye: 0, 'leg-bye': 0 }
  const falls = []
  const uncertain = new Set()
  let runs = 0, legal = 0, previous, over
  let players = !demo
  for (const ball of rows) {
    const { seq, batterRuns, extraType, isLegal, isWicket, wicketType } = ball
    const wide = extraType === 'wide'
    const noBall = extraType === 'no-ball'
    const bye = extraType === 'bye' || extraType === 'leg-bye'
    if (!count(seq) || seq < 1 || (previous != null && seq !== previous + 1) ||
        ball.over !== Math.floor(legal / 6) || ball.ballInOver !== legal % 6 + 1 ||
        typeof isWicket !== 'boolean' || isLegal !== !(wide || noBall) ||
        ![batterRuns, ball.extras, ball.runs].every(count) || ball.runs !== batterRuns + ball.extras ||
        (ball.extras ? !Object.hasOwn(extras, extraType) : extraType !== 'none') ||
        ((wide || bye) && batterRuns) || (noBall && ball.extras > 1 && !batterRuns)) return null
    previous = seq
    if (ball.extras) extras[extraType] += ball.extras
    runs += ball.runs
    legal += Number(isLegal)

    const name = ball.batter?.trim()
    const bowler = ball.bowler?.trim()
    if (!name || !bowler || batting.get(name)?.dismissal) players = false
    const bat = batting.get(name) || { name, runs: 0, balls: 0, fours: 0, sixes: 0 }
    const bowl = bowling.get(bowler) || { name: bowler, balls: 0, maidens: 0, runs: 0, wickets: 0 }
    batting.set(name, bat)
    bowling.set(bowler, bowl)
    bat.runs += batterRuns
    if (!wide) bat.balls++
    if (batterRuns === 4) bat.fours++
    if (batterRuns === 6) bat.sixes++
    uncertain.delete(name)

    const charged = bye ? 0 : ball.runs
    bowl.runs += charged
    bowl.balls += Number(isLegal)
    if (over?.number !== ball.over) over = { number: ball.over, bowler, runs: 0 }
    if (over.bowler !== bowler) over.bowler = null
    over.runs += charged
    if (isLegal && legal % 6 === 0 && over.bowler && !over.runs) bowl.maidens++
    if (isWicket) {
      const credited = dismissals.has(wicketType)
      if (credited && (noBall || (wide && !['stumped', 'hit-wicket'].includes(wicketType)))) return null
      if (credited) {
        if (bowl.wickets !== null) bowl.wickets++
        bat.dismissal = wicketType + ' · ' + bowler
      } else {
        // The API identifies the striker, not the dismissed runner.
        for (const player of batting.keys()) uncertain.add(player)
        if (wicketType !== 'run-out') bowl.wickets = null
      }
      falls.push({ runs, wicket: falls.length + 1, overs: formatOvers(legal),
        label: credited && !demo ? name : wicketType || 'Dismissal unavailable' })
    }
  }
  if (runs !== score.runs || legal !== score.legalBalls || falls.length !== score.wickets) return null
  return {
    extras, falls, deliveries: rows.length,
    batters: players ? [...batting.values()].map(b => ({
      ...b, strikeRate: rate(b.runs, b.balls, 100),
      dismissal: b.dismissal || (uncertain.has(b.name) ? 'Dismissal unconfirmed' : 'Not out')
    })) : [],
    bowlers: players ? [...bowling.values()].map(b => ({
      ...b, overs: formatOvers(b.balls), economy: rate(b.runs, b.balls, 6)
    })) : []
  }
}
