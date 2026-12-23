const valid = n => Number.isSafeInteger(n) && n >= 0

export function formatOvers(balls) {
  return valid(balls) ? Math.floor(balls / 6) + '.' + balls % 6 : null
}

const normalizeName = value => value?.trim().replace(/\s+/g, ' ').toLowerCase()

function battingSide(match, label) {
  const name = normalizeName(label)
  if (!name || match.provider !== 'cricketdata') return name
  // Legacy feeds append an innings number. Never use a partial name or
  // assign a combined label to both teams.
  return name.replace(/\s+innings?\s+\d+$/, '')
}

export function scoresFor(match, team) {
  if (!team?.name || match.status === 'upcoming') return []
  const name = normalizeName(team.name)
  return (match.innings ?? [])
    .filter(row => battingSide(match, row.battingTeam) === name)
    .map(row => row.score)
    .filter(score => valid(score?.runs) && valid(score?.wickets))
    .map(score => ({ total: score.runs + '/' + score.wickets, overs: formatOvers(score.legalBalls) }))
}

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric'
})
const timeFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true
})

// A provider timestamp without an offset is UTC, never the browser's local time.
export function startTime(value) {
  if (typeof value !== 'string') return NaN
  const parts = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(value.trim())
  if (!parts) return NaN
  const [, day, time, zone] = parts
  const date = new Date(day + 'T00:00:00Z')
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day || time?.startsWith('24:')) return NaN
  return Date.parse(day + 'T' + (time || '00:00') + (zone || 'Z'))
}

export function fixtureDate(value) {
  const start = startTime(value)
  if (!Number.isFinite(start)) return null
  const date = new Date(start)
  return { date: dateFormat.format(date), time: timeFormat.format(date) + ' IST' }
}

export function formatType(value) {
  const raw = String(value ?? '').trim().toUpperCase()
  const key = raw.replace(/[\s_-]+/g, '')
  return ({ ONEDAYINTERNATIONAL: 'ODI', ONEDAY: 'ODI', TWENTY20: 'T20',
    TWENTY20INTERNATIONAL: 'T20I', T20INTERNATIONAL: 'T20I', TESTMATCH: 'TEST'
  })[key] || (/^(ODI|T20I?|TEST)$/.test(key) ? key : raw)
}

function eligible(match, now) {
  if (!match?.id || match.isDemo || match.id === 'demo') return false
  const start = startTime(match.matchDate)
  const raw = String(match.providerStatus ?? '').trim().toLowerCase().replace(/[_ -]+/g, ' ')
  if (match.status === 'upcoming') {
    return start > now && (!raw || /^(ns|not started|scheduled|upcoming|fixture)$/.test(raw))
  }
  if (match.status === 'completed') {
    // Legacy rows have only the normalized terminal status. Never promote an expired fixture.
    if (start > now) return false
    return raw ? /^(finished|completed?|drawn?|tied?|no result)$/.test(raw)
      : match.innings?.some(row => valid(row.score?.runs) && valid(row.score?.wickets))
  }
  if (match.status !== 'live' || !(start <= now)) return false
  const explicit = /^(live|in progress|innings break|(?:1st|2nd|3rd|4th|first|second|third|fourth) innings)$/.test(raw)
  if (!explicit && !(match.providerLive === true && !raw)) return false
  // Bound stale provider snapshots without changing their underlying result.
  const hours = ({ TEST: 144, T20: 8, T20I: 8, ODI: 16 })[formatType(match.matchType)] ?? 24
  return now - start < hours * 3600000
}

export function ordered(matches, status, now = Date.now()) {
  const unique = new Map()
  const priority = { upcoming: 1, live: 2, completed: 3 }
  for (const m of matches) {
    if (!eligible(m, now)) continue
    const providerId = String(m.providerMatchId ?? '').trim()
    const key = m.provider && providerId && providerId !== '0'
      ? m.provider + ':' + providerId : 'record:' + m.id
    const old = unique.get(key)
    if (!old || priority[m.status] > priority[old.status] ||
        (m.status === old.status && (startTime(m.updatedAt) || 0) > (startTime(old.updatedAt) || 0))) {
      unique.set(key, m)
    }
  }
  const time = m => {
    const start = startTime(m.matchDate)
    return Number.isFinite(start) ? start : -Infinity
  }
  const direction = status === 'completed' ? -1 : 1
  return [...unique.values()].filter(m => m.status === status)
    .sort((a, b) => direction * (time(a) - time(b)))
}

export function delivery(ball) {
  if (ball.isWicket) return ['W', 'wicket', 'Wicket']
  if (ball.extras > 0 || ball.isLegal === false) {
    const label = { wide: 'Wd', 'no-ball': 'Nb', bye: 'B', 'leg-bye': 'Lb' }[ball.extraType] ?? 'Ex'
    return [label, 'extra', (ball.extraType || 'Extra') + ', ' + ball.runs + ' runs']
  }
  if (!ball.runs) return ['•', 'dot', 'Dot ball']
  return [ball.runs, ball.runs === 6 ? 'six' : ball.runs === 4 ? 'four' : 'run', ball.runs + ' runs']
}

export const matchPath = match => '/matches/' + encodeURIComponent(match.id)
export const competition = m => (m.seriesName || m.title || '')
  .replace(/^(?:TBC|TBD)\s+vs\.?\s+(?:TBC|TBD),\s*/i, '')
  .replace(/\b(?:TBC|TBD)\b/gi, 'To Be Confirmed')

export function venueName(value) {
  const parts = (value || '').split(',').map(part => part.trim())
    .filter(part => part && !/^(?:TBC|TBD|N\/A|to be confirmed|to be determined)$/i.test(part))
  return parts.join(', ') || 'Venue to be confirmed'
}
export const initials = name => name?.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'
