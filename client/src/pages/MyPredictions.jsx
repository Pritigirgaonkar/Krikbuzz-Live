import { useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { FeedState } from '../components/common/UI'
import { PredictionHistory, PredictionStats } from '../components/matches/MatchPredictions'
import { watchPersonal } from '../services/live'
import { useFeed } from '../hooks/useMatches'
import { loadPersonalHistory, loadPersonalStats } from '../services/predictionService'
import { loadMatches } from '../services/matchService'
import { matchPath } from '../utils/match'
import './league.css'

function PersonalHistory() {
  const [filter, setFilter] = useState('All')
  const history = useFeed(loadPersonalHistory, null, 0, watchPersonal)
  const stats = useFeed(loadPersonalStats, null, 0, watchPersonal)
  const fixtures = useFeed(loadMatches, null)
  const matches = new Map()
  for (const match of fixtures.data.matches ?? []) {
    matches.set(match.id, match)
    if (match._id) matches.set(match._id, match)
  }
  function label(row) {
    const match = matches.get(row.match)
    if (!match) return row.match || 'Match unavailable'
    return <Link to={matchPath(match) + '#predictions'}>
      {match.isDemo && 'Demo · '}{match.title || match.teamA.name + ' vs ' + match.teamB.name}
      {row.demoCycle != null && ' · Cycle ' + row.demoCycle}
    </Link>
  }
  const rows = history.data.filter(row => {
    const state = row.settlementStatus ?? (row.isScored ? 'settled' : 'pending')
    return filter === 'All' || state === filter.toLowerCase()
  })
  return <main className="wrap league-page picks">
    <p className="eyebrow">Prediction League</p>
    <h1>My Predictions</h1>
    {stats.loading || stats.error ? <FeedState feed={stats} count={2} /> : <PredictionStats stats={stats.data} />}
    <div className="filters" role="group" aria-label="Prediction status">
      {['All', 'Pending', 'Settled'].map(name => <button type="button" key={name}
        aria-pressed={filter === name} onClick={() => setFilter(name)}>{name}</button>)}
    </div>
    {fixtures.error && <p>Match names unavailable. <button className="retry" onClick={fixtures.retry}>Retry</button></p>}
    <FeedState feed={history} empty="No predictions yet.">
      <PredictionHistory rows={rows} matchLabel={label} />
    </FeedState>
  </main>
}

export default function MyPredictions() {
  const { user } = useAuth()
  return user ? <PersonalHistory key={user.id} /> : <Navigate replace to="/login" state={{ from: '/my-predictions' }} />
}
