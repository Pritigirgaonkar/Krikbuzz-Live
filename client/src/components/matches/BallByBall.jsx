import { useState } from 'react'
import { ArrowLeft, ChevronDown, Clock3, List } from 'lucide-react'
import { Button, FeedState } from '../common/UI'
import { MatchLogo } from './DashboardCard'
import { fixtureDate, formatOvers } from '../../utils/match'
import { timeline, overSummary } from '../../utils/commentary'
import './ballByBall.css'

const filters = [['all', 'All Balls'], ['boundary', 'Boundaries'], ['wicket', 'Wickets'], ['extra', 'Extras']]
const pageSize = 24

function Delivery({ event }) {
  const { seq, over, ballInOver, batter, bowler, outcome } = event
  const numbered = Number.isInteger(over) && over >= 0 && ballInOver >= 1 && ballInOver <= 6
  return <li data-seq={seq} className="bb-event">
    <strong>{numbered ? over + '.' + ballInOver : '#' + seq}</strong>
    <span className={'ball ' + outcome.tone}>{outcome.mark}</span>
    <div>
      <b>{bowler?.trim() || 'Bowler unavailable'}</b> to <b>{batter?.trim() || 'Batter unavailable'}</b>
      <p>{outcome.text}</p>
    </div>
  </li>
}

function History({ events }) {
  const [filter, setFilter] = useState('all')
  const [limit, setLimit] = useState(pageSize)
  const selected = events.filter(e => filter === 'all' || e.outcome[filter])
  const groups = new Map()
  for (const event of selected.slice(0, limit)) {
    const key = Number.isInteger(event.over) && event.over >= 0 ? event.over : null
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(event)
  }
  return <>
    <div className="bb-controls">
      <div role="group" aria-label="Filter deliveries" className="filters">
        {filters.map(([key, name]) => <button type="button" key={key} aria-pressed={filter === key}
          onClick={() => { setFilter(key); setLimit(pageSize) }}>{name}</button>)}
      </div>
      <small aria-live="polite">{Math.min(limit, selected.length)} of {selected.length} · Latest first</small>
    </div>
    {!selected.length && <p className="notice">No deliveries match this filter.</p>}
    {[...groups].map(([over, rows]) => {
      // A page can end on ball 1 while a wide at the same position is still hidden.
      const summary = filter === 'all' && selected[limit]?.over !== over && overSummary(rows)
      return <section className="bb-over md-box" key={over ?? 'missing'}>
        <h3>{over == null ? 'Over unavailable' : 'Over ' + (over + 1)}
          {summary && <small>{summary}</small>}
        </h3>
        <ol>{rows.map(event => <Delivery key={event.seq} event={event} />)}</ol>
      </section>
    })}
    {selected.length > limit && <div className="text-center">
      <Button tone="outline" onClick={() => setLimit(n => n + pageSize)}>Load More <ChevronDown size={16} /></Button>
    </div>}
  </>
}

export default function BallByBall({ match, balls, select, verified }) {
  const [choice, setChoice] = useState(null)
  const updated = fixtureDate(match.updatedAt)
  const { events, incomplete } = timeline(balls.data)
  const innings = new Map(match.innings?.map(i => [i.inningsNumber, i]))
  for (const event of events) if (!innings.has(event.innings)) innings.set(event.innings, {})
  const numbers = [...innings.keys()].sort((a, b) => a - b)
  const current = choice ?? (innings.has(match.currentInnings) ? match.currentInnings : numbers.at(-1))
  const { battingTeam, score } = innings.get(current) || {}
  const team = [match.teamA, match.teamB].find(t => t.name === battingTeam)
  const overs = formatOvers(score?.legalBalls)
  const rows = events.filter(e => e.innings === current)
  return <section className="md-shell bb">
    <div className="bb-title">
      <h2><List size={22} />Ball-by-Ball Commentary</h2>
      {match.isDemo && <span className="demo-tag">Demo</span>}
      <button type="button" className="text-link" onClick={() => select('Overview')}><ArrowLeft size={16} />Back to Overview</button>
    </div>
    {match.status === 'upcoming' ? <p className="notice">Commentary will be available once the match starts.</p> : <>
      <div className="bb-head md-box">
        <div className="bb-team">
          {team && <MatchLogo team={team} />}
          <div><small>{current ? 'Innings ' + current : 'Innings unavailable'}</small><strong>{battingTeam || 'Batting team unavailable'}</strong></div>
          <b>{Number.isInteger(score?.runs) && Number.isInteger(score?.wickets) ? score.runs + '/' + score.wickets : 'Score unavailable'}
            <small>{overs ? overs + ' ov' : 'Overs unavailable'}</small>
          </b>
        </div>
        <div className="bb-innings" role="group" aria-label="Commentary innings">
          {numbers.map(n => <button type="button" key={n} aria-pressed={current === n}
            onClick={() => setChoice(n)}>Innings {n}</button>)}
        </div>
        <div className="bb-update">
          {updated && <time dateTime={match.updatedAt}><Clock3 size={14} />Last updated {updated.date} · {updated.time}</time>}
          {match.status === 'live' && !verified && <span>Snapshot · Live updates paused</span>}
        </div>
      </div>
      {balls.gap && <p>Some deliveries are missing. Checking for updates.</p>}
      {incomplete && <p>Some deliveries are missing sequence or innings information.</p>}
      <FeedState feed={{ ...balls, data: rows }} empty="Ball-by-ball commentary unavailable." count={2}>
        <History key={current} events={rows} />
      </FeedState>
    </>}
  </section>
}
