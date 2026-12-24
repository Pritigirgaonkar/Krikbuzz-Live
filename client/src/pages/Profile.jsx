import { LogOut, ShieldCheck, Target, Trophy } from 'lucide-react'
import { useAuth } from '../auth/AuthContext'
import { Button, FeedState } from '../components/common/UI'
import { PredictionStats } from '../components/matches/MatchPredictions'
import { watchPersonal } from '../services/live'
import { useFeed } from '../hooks/useMatches'
import { loadPersonalStats } from '../services/predictionService'
import { initials } from '../utils/match'
import './account.css'

export default function Profile() {
  const { user, signOut } = useAuth()
  const stats = useFeed(loadPersonalStats, null, 0, watchPersonal)
  return <main className="wrap league-page account-page">
    <p className="eyebrow">My account</p>
    <h1>My Profile</h1>
    <section className="md-box account-identity">
      <span className="avatar" aria-hidden="true">{initials(user.name)}</span>
      <div><h2>{user.name}</h2><p>{user.email}</p></div>
      <span className="badge">{user.role}</span>
    </section>
    <section className="md-box account-stats">
      <h2>Prediction statistics</h2>
      {stats.loading || stats.error ? <FeedState feed={stats} count={2} /> : <PredictionStats stats={stats.data} />}
    </section>
    <nav className="account-actions" aria-label="Profile actions">
      <Button to="/my-predictions"><Target size={17} />My Predictions</Button>
      <Button to="/leaderboard" tone="outline"><Trophy size={17} />Leaderboard</Button>
      {user.role === 'admin' && <Button to="/admin" tone="outline"><ShieldCheck size={17} />Admin Dashboard</Button>}
      <Button onClick={signOut} tone="outline"><LogOut size={17} />Logout</Button>
    </nav>
  </main>
}
