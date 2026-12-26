import { useState } from 'react'
import { ArrowLeft, Flag, Table2 } from 'lucide-react'
import { MatchLogo } from './DashboardCard'
import { formatOvers } from '../../utils/match'
import { scorecard } from '../../utils/scorecard'
import './scorecard.css'

function Total({ score }) {
  if (!Number.isInteger(score?.runs) || !Number.isInteger(score?.wickets)) return 'Score unavailable'
  const overs = formatOvers(score.legalBalls)
  return <>{score.runs}/{score.wickets} <small>{overs ? overs + ' ov' : 'Overs unavailable'}</small></>
}

function PlayerTable({ batting, rows }) {
  const columns = batting ? ['Runs', 'Balls', '4s', '6s', 'SR'] : ['Overs', 'M', 'Runs', 'W', 'Econ']
  const title = batting ? 'Batting' : 'Bowling'
  return <section className="md-box sc-table">
    <h3><Table2 size={17} />{title}</h3>
    <div className="sc-scroll" tabIndex={0} role="region" aria-label={title}>
      <table aria-label={title}>
        <thead><tr><th scope="col">{batting ? 'Batter' : 'Bowler'}</th>
          {columns.map(col => <th key={col} scope="col">{col}</th>)}</tr></thead>
        <tbody>{rows.map(row => {
          const values = batting ? [row.runs, row.balls, row.fours, row.sixes, row.strikeRate]
            : [row.overs, row.maidens, row.runs, row.wickets, row.economy]
          return <tr key={row.name}>
            <th scope="row">{row.name}{row.dismissal === 'Not out' && <em> *</em>}
              {batting && <small>{row.dismissal}</small>}
            </th>
            {values.map((value, i) => <td key={columns[i]}>{value ?? '—'}</td>)}
          </tr>
        })}</tbody>
      </table>
    </div>
  </section>
}

function Breakdown({ card, score, demo }) {
  const { extras, falls } = card
  return <>
    {!card.batters.length && <p className="sc-note">{demo
      ? 'Demo player names are reused. Individual statistics are unavailable.'
      : 'Player identities are incomplete or inconsistent. Individual statistics are unavailable.'}</p>}
    <div className="sc-columns">
      <div>
        {card.batters.length > 0 && <PlayerTable batting rows={card.batters} />}
        <section className="md-box sc-totals">
          <h3>Extras <b>{Object.values(extras).reduce((sum, n) => sum + n, 0)}</b></h3>
          <p>Wides {extras.wide} · No-balls {extras['no-ball']} · Byes {extras.bye} · Leg-byes {extras['leg-bye']}</p>
          <h3>Total <b><Total score={score} /></b></h3>
        </section>
      </div>
      <div>
        {card.bowlers.length > 0 && <PlayerTable rows={card.bowlers} />}
        <section className="md-box sc-falls">
          <h3><Flag size={17} />Fall of wickets</h3>
          {!falls.length && <p>No wickets lost.</p>}
          {falls.map(f => <div key={f.wicket}><b>{f.runs}/{f.wicket}</b><span>{f.label}</span><small>{f.overs} ov</small></div>)}
        </section>
      </div>
    </div>
    <p className="sc-note">{card.deliveries} deliveries reconciled with the innings total.
      {!demo && ' * Not out · 4s and 6s count four- and six-run shots off the bat. A dash means unavailable.'}</p>
  </>
}

export default function Scorecard({ match, balls, select, verified }) {
  const innings = [...(match.innings || [])].sort((a, b) => a.inningsNumber - b.inningsNumber)
  const [number, setNumber] = useState(null)
  const selected = innings.find(i => i.inningsNumber === (number ?? match.currentInnings)) || innings[0]
  const card = selected && scorecard(selected, balls.data, match.isDemo)
  return <section className="md-shell sc">
    <div className="sc-heading">
      <h2>Scorecard</h2>
      {match.isDemo && <span className="demo-tag">Demo</span>}
      {match.status === 'live' && !verified && <span className="badge snapshot">Snapshot</span>}
      <button type="button" className="text-link" onClick={() => select('Overview')}><ArrowLeft size={16} />Back to Overview</button>
    </div>
    {match.status === 'upcoming' ? <p className="notice">Scorecard will be available once the match starts.</p>
      : !selected ? <p className="notice">Innings statistics unavailable.</p> : <>
        <div role="group" aria-label="Select innings" className="sc-select">
          {innings.map(i => {
            const team = [match.teamA, match.teamB].find(t => t.name === i.battingTeam) || { name: i.battingTeam }
            return <button key={i.inningsNumber} type="button" aria-pressed={selected === i} onClick={() => setNumber(i.inningsNumber)}>
              <MatchLogo team={team} />
              <span><small>Innings {i.inningsNumber}</small>{i.battingTeam}</span>
              <b><Total score={i.score} /></b>
            </button>
          })}
        </div>
        {balls.loading ? <p role="status">Loading scorecard…</p> : balls.error ?
          <p className="notice">{balls.error} <button className="retry" onClick={balls.retry}>Retry</button></p>
          : card ? <Breakdown card={card} score={selected.score} demo={match.isDemo} />
            : <p className="notice">Detailed statistics unavailable. The delivery record is incomplete or does not match the innings total.</p>}
      </>}
  </section>
}
