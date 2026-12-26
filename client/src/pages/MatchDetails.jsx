import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, BarChart3, CalendarDays, LayoutDashboard, List, MapPin, MessagesSquare, Sparkles, Table2, Trophy } from 'lucide-react'
import { Badge, FeedState } from '../components/common/UI'
import { MatchSide } from '../components/matches/DashboardCard'
import MatchOverview from '../components/matches/MatchOverview'
import { watchMatches } from '../services/live'
import { useRooms } from '../hooks/useRealtime'
import { useDemoLive, useFeed } from '../hooks/useMatches'
import { loadMatch } from '../services/matchService'
import { competition, fixtureDate, formatType, ordered, venueName } from '../utils/match'
import './details.css'

const tabs = [
  ['Overview', LayoutDashboard], ['Scorecard', Table2], ['Ball-by-Ball Commentary', List],
  ['Predictions', BarChart3], ['Fan Chat', MessagesSquare], ['Ask AI', Sparkles], ['Match Leaderboard', Trophy]
]

function Scoreboard({ match, status, play, paused }) {
  const date = fixtureDate(match.matchDate)
  const updated = fixtureDate(match.updatedAt)
  return <section className="md-score md-box">
    <div className="md-title">
      <h1>{competition(match) || 'Match details'} {match.matchType && ' · ' + formatType(match.matchType)}</h1>
      <div className="flex items-center gap-2">
        {match.isDemo && <span className="demo-tag">Demo</span>}
        <Badge status={status} />
      </div>
    </div>
    <div className="md-sides">
      <MatchSide team={match.teamA} match={match} details />
      <b>VS</b>
      <MatchSide team={match.teamB} match={match} details />
    </div>
    <div className="md-line">
      {match.status === 'upcoming' && <strong>Match has not started yet</strong>}
      {match.status === 'completed' && <strong>{play.result}</strong>}
      {play.inning && <span>Innings {play.inning.inningsNumber} · {play.inning.battingTeam}</span>}
      {play.target && <span>Target {play.target}</span>}
      {play.rate && <span>CRR {play.rate}</span>}
      {play.required && <span>RRR {play.required}</span>}
      {status === 'snapshot' && <span>{paused ? 'Automatic live updates paused' : 'Stored score'}</span>}
    </div>
    <div className="md-info">
      <span><CalendarDays size={16} />{date ? date.date + (status === 'upcoming' ? ' · ' + date.time : '') : 'Date unavailable'}</span>
      <span><MapPin size={16} />{venueName(match.venue)}</span>
      {updated && <time dateTime={match.updatedAt}>Last updated {updated.date} · {updated.time}</time>}
    </div>
  </section>
}

function MatchCentre({ match, liveFeed }) {
  useRooms([match])
  const { hash } = useLocation()
  const navigate = useNavigate()
  const [tab, setTab] = useState(({ '#scorecard': 'Scorecard', '#predictions': 'Predictions', '#chat': 'Fan Chat', '#ask': 'Ask AI', '#leaderboard': 'Match Leaderboard' })[hash] || 'Overview')
  const upcoming = match.status === 'upcoming'
  const active = match.status === 'live'
  const demoLive = useDemoLive(match)
  const verified = match.isDemo ? demoLive : liveFeed?.state === 'ready' && liveFeed.activeIds?.includes(match.providerMatchId)
    && ordered([match], 'live').length > 0
  const status = active && !verified ? 'snapshot' : match.status
  const inning = !upcoming && match.innings?.find(i => i.inningsNumber === match.currentInnings)
  const score = inning?.score
  const target = active && Number.isInteger(match.target) && match.target > 0 ? match.target : null
  const play = {
    inning, target, verified,
    rate: score?.legalBalls > 0 && Number.isFinite(score.runs) ? (score.runs * 6 / score.legalBalls).toFixed(2) : null,
    required: target && Number.isFinite(match.requiredRunRate) ? match.requiredRunRate.toFixed(2) : null,
    result: typeof match.result === 'string' && match.result.trim() ||
      (/^(drawn?|tied?|no result)$/i.test(match.providerStatus) ? match.providerStatus : 'Result details unavailable')
  }
  function select(name) {
    if (name === 'Scorecard' || hash === '#scorecard')
      navigate({ hash: name === 'Scorecard' ? '#scorecard' : '' }, { replace: true })
    setTab(name)
    const button = document.getElementById('match-tab-' + name.replaceAll(' ', '-'))
    button?.focus({ preventScroll: true })
    button?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  return <>
    <Scoreboard match={match} status={status} play={play} paused={!match.isDemo && liveFeed?.state === 'disabled'} />
    <nav className="md-tabs" aria-label="Match sections">
      {tabs.map(([name, Icon]) => <button key={name} type="button" id={'match-tab-' + name.replaceAll(' ', '-')}
        aria-pressed={tab === name} onClick={() => select(name)}><Icon size={16} />{name}</button>)}
    </nav>
    <MatchOverview match={match} play={play} select={select} tab={tab} />
  </>
}

function SelectedMatch({ id }) {
  const feed = useFeed(loadMatch, id, 30000, watchMatches)
  return <FeedState feed={feed} empty="Match not found." count={1}>
    {feed.stale && <p>Refresh failed. Showing the last available snapshot.</p>}
    {feed.data.length > 0 && <MatchCentre {...feed.data[0]} />}
  </FeedState>
}

export default function MatchDetails() {
  const { id } = useParams()
  return <main className="match-details">
    <div className="wrap">
      <Link className="text-link md-back" to="/matches"><ArrowLeft size={17} />Back to All Matches</Link>
      <SelectedMatch key={id} id={id} />
    </div>
  </main>
}
