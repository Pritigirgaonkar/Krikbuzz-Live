import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import Scorecard from '../components/matches/Scorecard'
import { savedScores } from '../services/savedScores'

function Synced({ date }) {
  return <small>Last synced <time dateTime={date}>{new Date(date).toLocaleString()}</time></small>
}

function SavedView({ id }) {
  const [cards, setCards] = useState(null)
  const navigate = useNavigate()
  useEffect(() => {
    let active = true
    savedScores(id).then(rows => { if (active) setCards(rows) })
      .catch(() => { if (active) setCards([]) })
    return () => { active = false }
  }, [id])
  if (!cards) return <p role="status">Loading saved scores…</p>
  if (!id) return <section className="md-box md-stack">
    <h1>Saved scorecards</h1>
    {!cards.length && <p>No saved scorecards. Open a match online to save it here.</p>}
    {cards.map(({ match, savedAt }) => <div key={match.id}>
      <Link className="text-link" to={'/matches/' + match.id + '#scorecard'}>
        {match.isDemo && 'Demo · '}{match.title || match.teamA.name + ' vs ' + match.teamB.name}
      </Link>
      <Synced date={savedAt} />
    </div>)}
  </section>
  if (!cards.length) return <p className="notice">This match isn’t saved offline. Reconnect to load it.</p>
  const { match, balls, savedAt } = cards[0]
  return <div className="md-stack">
    <div className="md-box">
      <h1>{match.title || match.teamA.name + ' vs ' + match.teamB.name}</h1>
      {match.result && <p>{match.result}</p>}
      <Synced date={savedAt} />
    </div>
    <Scorecard match={match} balls={{ data: balls }} select={() => navigate('/matches')} />
  </div>
}

export default function OfflineScores() {
  const { id } = useParams()
  return <main className="match-details">
    <div className="wrap">
      {id && <Link className="text-link md-back" to="/matches">All saved scorecards</Link>}
      <SavedView key={id} id={id} />
    </div>
  </main>
}
