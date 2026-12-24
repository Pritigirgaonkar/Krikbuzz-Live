import { Trophy } from 'lucide-react'
import { useAuth } from '../auth/AuthContext'
import { FeedState } from '../components/common/UI'
import { Podium } from '../components/home/Promos'
import { watchBoard } from '../services/live'
import { useFeed } from '../hooks/useMatches'
import { loadRankings } from '../services/leaderboardService'
import { initials } from '../utils/match'
import './league.css'

export function Rankings({ matchId = null }) {
  const { user } = useAuth()
  const feed = useFeed(loadRankings, matchId, 0, watchBoard)
  const mine = feed.data.find(row => row.user.id === user?.id)
  return <div className="ranking-board">
    <FeedState feed={feed} empty="No ranked predictors yet.">
      {!matchId && <Podium feed={feed} />}
      {mine && <div className="personal-rank"><Trophy size={18} /> Your rank #{mine.rank}
        <strong>{mine.totalPoints} pts</strong></div>}
      <table aria-label={matchId ? 'Match rankings' : 'Global rankings'}>
        <thead><tr><th>Rank</th><th>Fan</th><th>Points</th></tr></thead>
        <tbody>{feed.data.map(row => <tr key={row.user.id} className={row === mine ? 'rank-self' : undefined}>
          <td>#{row.rank}</td>
          <th scope="row"><div><span className="avatar" aria-hidden="true">{initials(row.user.name)}</span>
            <span>{row.user.name}{row === mine && <em> (You)</em>}</span></div></th>
          <td>{row.totalPoints}</td>
        </tr>)}</tbody>
      </table>
    </FeedState>
  </div>
}

export default function Leaderboard() {
  return <main className="wrap league-page">
    <p className="eyebrow">Prediction League</p>
    <h1>Global Leaderboard</h1>
    <Rankings />
  </main>
}
