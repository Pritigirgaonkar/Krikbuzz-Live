import { useRef, useState } from 'react'
import { Activity, FlaskConical, Radio, RefreshCw } from 'lucide-react'
import { Button, FeedState } from '../components/common/UI'
import { useFeed } from '../hooks/useMatches'
import { loadHealth, startDemo } from '../services/adminService'
import { loadMatches } from '../services/matchService'
import { fixtureDate, ordered } from '../utils/match'
import './account.css'

function timestamp(value) {
  const date = fixtureDate(value)
  return date ? date.date + ' · ' + date.time : 'Unavailable'
}

function DemoControl({ match, setStarting }) {
  const dialog = useRef(null)
  const lock = useRef(false)
  const [state, setState] = useState('idle')
  const [error, setError] = useState('')
  async function confirmStart() {
    if (lock.current || !dialog.current.open) return
    lock.current = true
    setStarting(true)
    dialog.current.close()
    setError('')
    setState('pending')
    try {
      await startDemo(match)
      setState('started')
    } catch (err) {
      const status = err.response?.status
      const conflict = err.response?.data?.message
      if (status === 409 && conflict === 'Match simulation is already running.') {
        setState('running')
        return
      }
      setState('idle')
      lock.current = false
      setError(status === 403 ? 'The server denied access to this simulator.'
        : status === 404 ? 'The public demo was not found.'
        : status === 409 ? 'Start the simulator on the designated demo worker.'
        : 'Start was not confirmed. Check the worker before trying again.')
    } finally {
      setStarting(false)
    }
  }
  return <section className="md-box account-demo">
    <h2><FlaskConical size={19} />Demo simulator</h2>
    {!match ? <p>Public demo unavailable.</p> : <>
      <h3>{match.teamA.name} vs {match.teamB.name}</h3>
      <p>Stored match status · {match.status || 'Unavailable'}</p>
      <p>Last updated · {timestamp(match.updatedAt)}</p>
      <p role="status">{{
        idle: 'The stored score does not indicate whether the simulator is running.',
        pending: 'Waiting for the demo worker…',
        started: 'The server confirmed the simulator started. Refresh to check the match snapshot.',
        running: 'The server reported that simulation is already running.'
      }[state]}</p>
      {error && <p role="alert">{error}</p>}
      <div className="account-actions">
        <Button onClick={() => dialog.current.showModal()} disabled={state !== 'idle'}>Start simulation</Button>
        <Button to="/matches/demo" tone="outline">View demo</Button>
      </div>
      <dialog ref={dialog} aria-labelledby="start-title">
        <h2 id="start-title">Start public demo simulation?</h2>
        <p>This will continuously write demo deliveries and may settle predictions. There is no stop control in this dashboard.</p>
        <div className="account-actions">
          <Button tone="outline" onClick={() => dialog.current.close()}>Cancel</Button>
          <Button tone="gold" onClick={confirmStart}>Confirm start</Button>
        </div>
      </dialog>
    </>}
  </section>
}

function Snapshot({ data, setStarting }) {
  const { matches, liveFeed } = data
  const demo = matches.find(m => m.id === 'demo' && m.isDemo && m.provider !== 'sportmonks')
  const now = Date.now()
  const available = ordered(matches, 'live', now)
  const active = new Set(liveFeed?.activeIds)
  const live = ['ready', 'partial'].includes(liveFeed?.state) && Array.isArray(liveFeed.activeIds)
    ? available.filter(m => active.has(m.providerMatchId)).length : '—'
  return <>
    <section className="md-box account-stats">
      <h2>Match inventory</h2>
      <dl className="picks-stats">
        <div><dt>Stored · including demos</dt><dd>{matches.length}</dd></div>
        <div><dt>Verified live</dt><dd>{live}</dd></div>
        <div><dt>Upcoming</dt><dd>{ordered(matches, 'upcoming', now).length}</dd></div>
        <div><dt>Completed</dt><dd>{ordered(matches, 'completed', now).length}</dd></div>
      </dl>
    </section>
    <div className="account-grid">
      <section className="md-box">
        <h2><Radio size={19} />Live synchronization</h2>
        <span className="badge">{liveFeed?.state || 'Unknown'}</span>
        <p>Last successful sync · {timestamp(liveFeed?.lastSuccess)}</p>
        <p>Verified live counts use the latest provider check. A dash means no verified count is available.</p>
      </section>
      <DemoControl match={demo} setStarting={setStarting} />
    </div>
  </>
}

export default function AdminDashboard() {
  const [starting, setStarting] = useState(false)
  const health = useFeed(loadHealth, null)
  const matches = useFeed(loadMatches, null)
  return <main className="wrap league-page account-page">
    <p className="eyebrow">Operations</p>
    <h1>Admin Dashboard</h1>
    <section className="md-box account-health">
      <h2><Activity size={20} />API health</h2>
      <span role="status">{health.loading ? 'Checking…' : health.error ? 'Health check unavailable' : health.data[0]}</span>
      <Button tone="outline" disabled={starting || matches.loading || health.loading}
        onClick={() => { health.retry(); matches.retry() }}><RefreshCw size={16} />Refresh snapshot</Button>
    </section>
    {matches.loading || matches.error ? <FeedState feed={matches} count={2} /> : <Snapshot data={matches.data} setStarting={setStarting} />}
  </main>
}
