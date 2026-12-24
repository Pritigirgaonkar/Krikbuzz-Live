const count = value => Number.isSafeInteger(value) && value >= 0
const extras = { wide: 'Wide', 'no-ball': 'No-ball', bye: 'Bye', 'leg-bye': 'Leg-bye' }
const runs = n => n + (n === 1 ? ' run' : ' runs')

export function describeBall(ball) {
  const extra = ball.extras > 0 || ball.isLegal === false || Object.hasOwn(extras, ball.extraType)
  const boundary = [4, 6].includes(ball.batterRuns) && ball.extraType !== 'wide'
  const wicket = ball.isWicket === true
  const label = Object.hasOwn(extras, ball.extraType) ? extras[ball.extraType] : 'Extra'
  const parts = []
  if (wicket) parts.push(ball.wicketType ? 'Wicket · ' + ball.wicketType : 'Wicket')
  if (boundary) parts.push(ball.batterRuns === 4 ? 'FOUR' : 'SIX')
  if (extra) {
    parts.push(label + (count(ball.extras) ? ' · ' + runs(ball.extras) : ''))
    if (ball.batterRuns > 0 && !boundary) parts.push(runs(ball.batterRuns) + ' off the bat')
  }
  if (!count(ball.runs)) parts.push('Runs unavailable')
  else if (!parts.length) parts.push(ball.runs === 0 && ball.isLegal === true ? 'Dot ball' : runs(ball.runs))
  else if (wicket || (extra && ball.runs !== ball.extras)) parts.push(runs(ball.runs) + ' total')
  let tone = 'run'
  let mark = count(ball.runs) ? ball.runs : '–'
  if (wicket) { tone = 'wicket'; mark = 'W' }
  else if (ball.extraType === 'wide' || ball.extraType === 'no-ball' || ball.isLegal === false) {
    tone = 'extra'
    mark = ball.extraType === 'wide' ? 'Wd' : ball.extraType === 'no-ball' ? 'Nb' : 'Ex'
  } else if (boundary) {
    tone = ball.batterRuns === 4 ? 'four' : 'six'
    mark = ball.batterRuns
  } else if (!ball.runs) tone = 'dot'
  return { mark, tone, text: parts.join(' · '), boundary, wicket, extra }
}

// Sequence is the unique key. Illegal deliveries can repeat a cricket position.
export function timeline(rows) {
  const unique = new Map()
  let incomplete = false
  for (const ball of rows) {
    if (!count(ball?.seq) || !ball.seq || !count(ball.innings) || !ball.innings) {
      incomplete = true
      continue
    }
    if (!unique.has(ball.seq)) unique.set(ball.seq, ball)
  }
  const events = [...unique.values()].sort((a, b) => b.seq - a.seq)
    .map(ball => ({ ...ball, outcome: describeBall(ball) }))
  return { events, incomplete }
}

export function overSummary(events) {
  let legal = 0, total = 0, wickets = 0, previous
  for (let i = events.length - 1; i >= 0; i--) {
    const b = events[i]
    if (!count(b.over) || legal >= 6 || b.ballInOver !== legal + 1 ||
        (previous != null && b.seq !== previous + 1) || !count(b.runs) ||
        typeof b.isLegal !== 'boolean' || typeof b.isWicket !== 'boolean' ||
        (b.isLegal && ['wide', 'no-ball'].includes(b.extraType))) return null
    previous = b.seq
    legal += Number(b.isLegal)
    total += b.runs
    wickets += Number(b.isWicket)
  }
  return legal === 6 ? runs(total) + ' · ' + wickets + (wickets === 1 ? ' wicket' : ' wickets') : null
}
