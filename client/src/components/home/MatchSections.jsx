import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button, FeedState, SectionHeading } from '../common/UI'
import { MatchCard, FixtureCard } from '../matches/MatchCard'
import { fixtureDate } from '../../utils/match'

function MatchGrid({ feed, status, size = 3 }) {
  const [limit, setLimit] = useState(size)
  const fixtures = status === 'upcoming'
  const Card = fixtures ? FixtureCard : MatchCard
  const empty = { live: 'No matches are live right now.', upcoming: 'No upcoming fixtures are scheduled.', completed: 'No results available yet.' }
  return <FeedState feed={feed} count={size} empty={feed.notice || empty[status]}>
    <div className={size === 2 ? 'fixtures' : 'cards'}>
      {feed.data.slice(0, limit).map(match => <Card match={match} key={match.id} />)}
    </div>
    {limit < feed.data.length && <div className="mt-6 text-center"><Button tone="outline" onClick={() => setLimit(limit + size)}>
      Show more <ChevronDown size={16} /></Button></div>}
  </FeedState>
}

export function LiveMatchesSection({ feeds }) {
  const [status, setStatus] = useState('live')
  const sync = fixtureDate(feeds.live.lastSuccess)
  return <section id="live" className="block-section">
    <SectionHeading label="On the pitch" title="Live Matches" controls={
      <div className="filters" role="group" aria-label="Filter matches">
        {['live', 'upcoming', 'completed'].map(value => <button key={value} type="button"
          aria-pressed={status === value} onClick={() => setStatus(value)}>
          {value === 'live' && <i />}{value[0].toUpperCase() + value.slice(1)}
        </button>)}
      </div>}>{status === 'live' && sync
        ? `${feeds.live.notice || ''} Last synced ${sync.date} · ${sync.time}`
        : 'Ball-by-ball action from matches around the world.'}</SectionHeading>
    <MatchGrid key={status} feed={feeds[status]} status={status} />
  </section>
}

export function UpcomingMatchesSection({ feed }) {
  return <section id="upcoming" className="block-section">
    <SectionHeading label="Coming up next" title="Next on the Calendar">Plan your cricket viewing with upcoming fixtures.</SectionHeading>
    <MatchGrid feed={feed} status="upcoming" size={2} />
  </section>
}

export function RecentResultsSection({ feed }) {
  return <section id="results" className="block-section">
    <SectionHeading label="The final word" title="Recent Results">Catch up on completed matches and final scores.</SectionHeading>
    <MatchGrid feed={feed} status="completed" />
  </section>
}
