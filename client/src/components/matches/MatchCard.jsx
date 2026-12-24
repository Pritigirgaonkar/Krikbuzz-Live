import { ArrowRight, MapPin, CalendarDays } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Badge } from '../common/UI'
import { useFeed } from '../../hooks/useMatches'
import { loadBalls } from '../../services/matchService'
import { competition, delivery, fixtureDate, formatType, matchPath, scoresFor, venueName } from '../../utils/match'
import TeamLogo, { unconfirmed } from './TeamLogo'

export function Team({ team, compact = false }) {
  return <span className="team">
    <TeamLogo team={team} />
    {unconfirmed(team) ? 'To Be Confirmed' : compact ? team.shortName || team.name : team.name}
  </span>
}

export function Score({ match, team }) {
  const scores = scoresFor(match, team)
  return scores.length ? <span className="score">{scores.map(({ total, overs }, i) =>
    <span key={i}>{total} {overs && <small>({overs})</small>}</span>)}</span> : null
}

export function MatchSummary({ match, compact }) {
  return <div className="ticker-teams">
    {[match.teamA, match.teamB].map((team, i) => <div className="team-score" key={i}>
      <Team team={team} compact={compact} />
      <Score match={match} team={team} />
    </div>)}
  </div>
}

function RecentBalls({ match }) {
  const feed = useFeed(loadBalls, match)
  if (feed.error) return <button className="retry" type="button" onClick={feed.retry}>Retry recent balls</button>
  if (!feed.data.length) return null
  return <div className="flex flex-wrap items-center gap-1.5" aria-label="Recent balls">
    {feed.data.map(b => {
      const [label, color, description] = delivery(b)
      return <span className={'ball ' + color} key={b.seq} aria-label={description} title={description}>{label}</span>
    })}
  </div>
}

export function MatchStatus({ match }) {
  const time = fixtureDate(match.snapshotAt)
  if (!time) return <Badge status={match.status} />
  return <div className="ml-auto grid min-w-32 justify-items-end gap-1 text-right">
    <Badge status="snapshot" />
    <time className="text-xs text-muted" dateTime={match.snapshotAt}>Last updated {time.date} · {time.time}</time>
  </div>
}

function Info({ match }) {
  return <div className="meta flex items-center gap-2">
    {match.isDemo && <span className="demo-tag">Demo</span>}
    {match.matchType && <b>{formatType(match.matchType)}</b>}
    <span className="truncate" title={competition(match)}>{competition(match)}</span>
    <MatchStatus match={match} />
  </div>
}

function MatchLink({ match }) {
  return <Link className="text-link" to={matchPath(match)}>{match.status === 'completed' ? 'View Scorecard' : 'View Match'} <ArrowRight size={15} /></Link>
}

export function MatchCard({ match }) {
  const live = match.status === 'live'
  return <article className="panel">
    <Info match={match} />
    <div className="rows">
      {[match.teamA, match.teamB].map((team, i) => <div key={i} className="flex items-center justify-between gap-2">
        <Team team={team} /><Score match={match} team={team} />
      </div>)}
    </div>
    <div className="card-bottom">
      {live ? <RecentBalls match={match} /> : <span>{fixtureDate(match.matchDate)?.date}</span>}
      <MatchLink match={match} />
    </div>
  </article>
}

export function FixtureCard({ match }) {
  const date = fixtureDate(match.matchDate)
  return <article className="panel fixture">
    <Info match={match} />
    <div className="versus flex items-center gap-3">
      <Team team={match.teamA} /><small>VS</small><Team team={match.teamB} />
    </div>
    <div className="card-bottom">
      <div className="grid gap-2">
        <span><CalendarDays size={14} />{date ? date.date + ' · ' + date.time : 'Date unavailable'}</span>
        <span><MapPin size={14} />{venueName(match.venue)}</span>
      </div>
      <MatchLink match={match} />
    </div>
  </article>
}
