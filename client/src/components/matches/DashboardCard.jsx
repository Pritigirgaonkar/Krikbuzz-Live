import { ArrowRight, CalendarDays, MapPin, Trophy } from 'lucide-react'
import { Link } from 'react-router-dom'
import { MatchStatus, Score } from './MatchCard'
import TeamLogo, { unconfirmed } from './TeamLogo'
import logos from './teamLogos.json'
import { competition, fixtureDate, formatType, matchPath, scoresFor, venueName } from '../../utils/match'

export function MatchLogo({ team }) {
  const logo = !unconfirmed(team) && logos.find(entry => team.providerTeamId
    ? entry.id === String(team.providerTeamId)
    : entry.name.toLowerCase() === team.name.trim().toLowerCase())
  const displayTeam = logo ? { ...team, imagePath: '/images/teams/' + logo.file } : team
  return <TeamLogo team={displayTeam} />
}

export function MatchSide({ team, match, details = false }) {
  const unknown = unconfirmed(team)
  return <div className="match-side">
    <MatchLogo team={team} />
    <div className="grow">
      <strong>{unknown ? 'To Be Confirmed' : team.name}</strong>
      {!unknown && team.shortName && <small>{team.shortName}</small>}
    </div>
    {details && match.status !== 'upcoming' && !scoresFor(match, team).length
      ? <small>Score unavailable</small> : <Score match={match} team={team} />}
  </div>
}

export default function DashboardCard({ match }) {
  const date = fixtureDate(match.matchDate)
  const upcoming = match.status === 'upcoming'
  const result = typeof match.result === 'string' && match.result.trim()
  const summary = match.status === 'completed'
    ? result || (/^(drawn?|tied?|no result)$/i.test(match.providerStatus) ? match.providerStatus : 'Result details unavailable')
    : !upcoming && match.providerStatus
  return <article className="panel match-tile" data-status={match.status}>
    <div className="match-meta">
      <Trophy size={16} />
      <strong>{competition(match) || 'Tournament unavailable'}</strong>
      {match.matchType && <b>{formatType(match.matchType)}</b>}
      <MatchStatus match={match} />
    </div>
    <div>
      <MatchSide team={match.teamA} match={match} />
      <MatchSide team={match.teamB} match={match} />
    </div>
    {summary && <p className="match-summary">{summary}</p>}
    <div className="card-bottom">
      <div>
        {date && <span><CalendarDays size={15} />{date.date}{upcoming && ' · ' + date.time}</span>}
        <span><MapPin size={15} />{venueName(match.venue)}</span>
      </div>
      <Link className="text-link" to={matchPath(match)}>View Match <ArrowRight size={15} /></Link>
    </div>
  </article>
}
