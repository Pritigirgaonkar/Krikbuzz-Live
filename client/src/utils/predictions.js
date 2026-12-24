// The API numbers overs from zero. Include an over opened by an illegal delivery.
export function predictionWindow(match, play, balls) {
  if (match.status === 'completed') return { reason: 'Predictions are closed for this match.' }
  if (match.status === 'upcoming') return { reason: 'Predictions will open when the match starts.' }
  if (match.status !== 'live' || (!match.isDemo && !play.verified)) {
    return { reason: 'Prediction eligibility unavailable for a stored snapshot.' }
  }
  const type = match.matchType?.toUpperCase().replace(/[\s_-]/g, '')
  const limit = match.isDemo ? 20 : {
    T10: 10, T10I: 10, T20: 20, T20I: 20, TWENTY20: 20, ODI: 50, LISTA: 50, ONEDAY: 50,
    TEST: Infinity, 'TEST/5DAY': Infinity, 'TEST/4DAY': Infinity, FIRSTCLASS: Infinity, FC: Infinity
  }[type]
  if (!limit) return { reason: 'Predictions are unavailable for this format.' }
  const score = play.inning?.score
  const innings = match.currentInnings
  if (!Number.isInteger(innings) || innings < 1 || innings > (limit === Infinity ? 4 : 2) ||
      !Number.isInteger(score?.legalBalls) || !Number.isInteger(score.wickets) || balls.error || balls.loading) {
    return { reason: 'Prediction eligibility unavailable.' }
  }
  const started = balls.data.reduce((max, ball) => ball.innings === innings ? Math.max(max, ball.over + 1) : max, 0)
  const over = Math.max(Math.ceil(score.legalBalls / 6), started)
  if (!Number.isSafeInteger(over)) return { reason: 'Prediction eligibility unavailable.' }
  if (score.wickets >= 10 || over >= limit || /innings break/i.test(match.providerStatus)) {
    return { reason: 'Predictions are closed for this innings.' }
  }
  return { innings, over }
}

export function outcome(row) {
  if (row.settlementStatus === 'cancelled') return 'Cancelled'
  if (row.isScored === true && (!row.settlementStatus || row.settlementStatus === 'settled')) {
    return ({ 10: 'Correct', 3: 'Adjacent', 0: 'Incorrect' })[row.points] || 'Unavailable'
  }
  return row.settlementStatus === 'pending' ? 'Pending' : 'Unavailable'
}

export function matchStats(rows) {
  let correct = 0, settled = 0, points = 0
  for (const row of rows) {
    const result = outcome(row)
    if (result === 'Unavailable' || !Number.isInteger(row.points)) return null
    if (result === 'Cancelled' || result === 'Pending') continue
    settled++
    if (result === 'Correct') correct++
    points += row.points
  }
  return { correct, points, total: rows.length, accuracy: settled ? Math.round(correct * 1000 / settled) / 10 + '%' : '—' }
}
