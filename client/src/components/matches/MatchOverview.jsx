import { useDeliveries } from '../../hooks/useRealtime'
import { hub, watchChat } from '../../services/live'
import { mergeChat } from '../../services/deliveryStream'
import { useEffect, useState } from 'react'
import { Activity, ArrowRight, BarChart3, List, MessagesSquare, Sparkles, Table2, Trophy } from 'lucide-react'
import { Button, FeedState } from '../common/UI'
import { useFeed } from '../../hooks/useMatches'
import { loadChat } from '../../services/matchService'
import { delivery, fixtureDate, formatType, venueName } from '../../utils/match'
import Scorecard from './Scorecard'
import BallByBall from './BallByBall'
import MatchPredictions from './MatchPredictions'
import MatchConversation, { ChatMessages } from './MatchConversation'
import { Rankings } from '../../pages/Leaderboard'
import { predictionWindow } from '../../utils/predictions'
import { useAuth } from '../../auth/AuthContext'
import WicketAlerts from './WicketAlerts'
import { saveScorecard } from '../../services/savedScores'

function Panel({ title, icon: Icon, children, action }) {
  return <section className="md-box">
    <div className="md-heading"><h2><Icon size={18} />{title}</h2>{action}</div>
    {children}
  </section>
}

function Indicator({ ball }) {
  const [label, color, description] = delivery(ball)
  return <span className={'ball ' + color} title={description} aria-label={description}>{label}</span>
}

function predictionStatus(match, play, user, balls) {
  const { reason, over } = predictionWindow(match, play, balls)
  if (reason) return reason
  if (!user) return 'Sign in as a fan to predict the next over.'
  if (user.role !== 'fan') return 'Only fans can submit predictions.'
  return `Over ${over + 1} has not started. Eligibility is subject to server confirmation.`
}

function Play({ match, play, balls }) {
  const current = balls.data.filter(ball => ball.innings === match.currentInnings).slice(-6)
  const last = current.at(-1)
  return <Panel title={match.status === 'completed' ? 'Final innings' : 'Current play'} icon={Activity}>
    <div className="md-players">
      <div><small>Batting · last delivery</small><strong>{last?.batter || play.inning?.battingTeam || 'Not available'}</strong></div>
      <div><small>Bowling · last delivery</small><strong>{last?.bowler || 'Not available'}</strong></div>
    </div>
    <div className="md-metrics">
      <div><small>Recent deliveries</small>
        <div className="flex flex-wrap gap-1">
          {current.length ? current.map(ball => <Indicator key={ball.seq} ball={ball} />)
            : <p>{balls.loading ? 'Loading…' : 'Ball-by-ball data unavailable.'}</p>}
        </div>
      </div>
      <div><small>Current run rate</small>{play.rate ? <strong>{play.rate}</strong> : 'Unavailable'}</div>
      <div><small>Required run rate</small>{play.required ? <strong>{play.required}</strong> : 'Unavailable'}</div>
    </div>
  </Panel>
}

function Commentary({ balls }) {
  return <FeedState compact feed={balls} empty="Ball-by-ball data unavailable.">
      {balls.data.slice(-3).reverse().map(ball => <div key={ball.seq} className="md-delivery">
        <b>{ball.over != null && ball.ballInOver != null ? ball.over + '.' + ball.ballInOver : '#' + ball.seq}</b>
        <Indicator ball={ball} />
        <span>{ball.commentary?.trim() || (Number.isInteger(ball.runs) ? delivery(ball)[2] : 'Commentary unavailable')}</span>
      </div>)}
    </FeedState>
}

export default function MatchOverview({ match, play, select, tab }) {
  const balls = useDeliveries(match)
  useEffect(() => {
    if (match.status !== 'upcoming' && !balls.loading && !balls.error && !balls.gap)
      saveScorecard(match, balls.data)
  }, [match, balls.data, balls.loading, balls.error, balls.gap])
  const chat = useFeed(loadChat, match.id, 0, watchChat)
  const [sent, setSent] = useState([])
  const room = match._id || match.id
  useEffect(() => hub.subscribe((event, message) => {
    if (event === 'newChatMessage' && message.matchId === room) {
      setSent(rows => mergeChat(rows, [message]))
    }
  }), [room])
  const [answers, setAnswers] = useState([])
  const messages = {
    ...chat,
    data: mergeChat(chat.data, sent),
    retry() { chat.retry() }
  }
  const { user } = useAuth()
  const upcoming = match.status === 'upcoming'
  const eligibility = predictionStatus(match, play, user, balls)
  const pending = <p>Match has not started yet</p>
  if (tab === 'Scorecard') return <Scorecard key={match.demoStart} match={match} balls={balls} select={select} verified={play.verified} />
  if (tab === 'Ball-by-Ball Commentary') return <BallByBall key={match.demoStart} match={match} balls={balls} select={select} verified={play.verified} />
  if (tab === 'Predictions') return <MatchPredictions match={match} play={play} balls={balls} select={select} />
  if (tab === 'Fan Chat' || tab === 'Ask AI') return <MatchConversation key={tab + user?.id}
    match={match} select={select} ai={tab === 'Ask AI'} messages={messages} user={user}
    onSent={message => setSent(rows => mergeChat(rows, [message]))}
    answers={answers.filter(row => row.owner === user?.id)}
    onAnswer={row => setAnswers(rows => [row, ...rows])} />
  if (tab !== 'Overview') {
    return <section className="md-box md-shell">
      <h2>{tab}</h2>
      <Button tone="outline" onClick={() => select('Overview')}>Back to Overview</Button>
      {user ? <Rankings key={user.id} matchId={match.id} /> :
        <div><Button to="/login" state={{ from: '/matches/' + match.id + '#leaderboard' }}>Log in to view match rankings</Button></div>}
    </section>
  }
  const date = fixtureDate(match.matchDate)
  const details = [
    ['Format', formatType(match.matchType)], ['Match', match.title],
    ['Venue', venueName(match.venue)], ['Date', date && date.date + ' · ' + date.time],
    ['Innings', upcoming ? 'Not started' : play.inning?.inningsNumber]
  ]
  return <div className="md-grid">
    <div className="md-stack">
      {!upcoming && <Play match={match} play={play} balls={balls} />}
      {!upcoming && Object.values(match.summaries ?? {}).map(summary =>
        <Panel key={summary.inningsNumber} icon={Table2}
          title={`Innings ${summary.inningsNumber} · ${summary.source === 'gemini' ? 'AI summary' : 'Local summary (no AI)'}`}>
          <ul>{summary.highlights.map(line => <li key={line}>{line}</li>)}</ul>
        </Panel>)}
      <Panel title="Match information" icon={Table2}>
        <WicketAlerts key={match.id + ':' + user?.id} match={match} user={user} />
        <dl>{details.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value || 'Unavailable'}</dd></div>)}</dl>
      </Panel>
    </div>
    <div className="md-stack">
      {upcoming ? <Panel title="Schedule" icon={Activity}>{pending}<p>{date && date.date + ' · ' + date.time}</p></Panel> :
        <Panel title="Latest commentary" icon={List} action={
          <button type="button" className="text-link" onClick={() => select('Ball-by-Ball Commentary')}>View all <ArrowRight size={14} /></button>}>
          <Commentary balls={balls} />
        </Panel>}
      <Panel title="Next-over prediction" icon={BarChart3}>
        <p>{eligibility}</p>
        {match.status === 'live' && <Button onClick={() => select('Predictions')}>View predictions <ArrowRight size={16} /></Button>}
      </Panel>
    </div>
    <div className="md-stack">
      <Panel title="Fan chat" icon={MessagesSquare} action={
        <button type="button" className="text-link" onClick={() => select('Fan Chat')}>Open chat <ArrowRight size={14} /></button>}>
        <ChatMessages messages={messages} preview />
      </Panel>
      <Panel title="Quick actions" icon={Sparkles}>
        {['Scorecard', 'Ask AI', 'Match Leaderboard'].map((name, index) => {
          const Icon = [Table2, Sparkles, Trophy][index]
          return <Button key={name} tone="outline" onClick={() => select(name)}><Icon size={16} />{name}</Button>
        })}
      </Panel>
    </div>
  </div>
}
