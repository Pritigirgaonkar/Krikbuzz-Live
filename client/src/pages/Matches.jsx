import { useState } from 'react'
import { useMatchFeeds } from '../hooks/useMatches'
import { CalendarDays, CircleCheck, Radio, Search } from 'lucide-react'
import { MatchGrid } from '../components/home/MatchSections'
import DashboardCard from '../components/matches/DashboardCard'
import { competition, fixtureDate, formatType } from '../utils/match'
import './matches.css'

const tabs = [['live', Radio], ['upcoming', CalendarDays], ['completed', CircleCheck]]

export default function Matches() {
  const feeds = useMatchFeeds()
  const [selected, setSelected] = useState('live')
  const [search, setSearch] = useState('')
  const [format, setFormat] = useState('All')
  const query = search.trim().toLowerCase()
  const filtered = {}
  for (const [status] of tabs) {
    const feed = feeds[status]
    const data = feed.data.filter(m => {
      const type = formatType(m.matchType)
      if (format !== 'All' && format !== (type === 'T20I' ? 'T20' : type)) return false
      return [m.teamA?.name, m.teamB?.name, m.teamA?.shortName, m.teamB?.shortName, competition(m), m.venue]
        .some(value => value?.toLowerCase().includes(query)) || !query
    })
    filtered[status] = { ...feed, data, noResults: feed.data.length > 0 && !data.length }
  }
  const feed = filtered[selected]
  const sync = fixtureDate(feed.lastSuccess)
  return <main className="matches-page">
    <div className="matches-banner">
      <div className="matches-width">
        <h1>Cricket Matches</h1>
        <p>Live scores, upcoming fixtures and recent results — all in one place.</p>
      </div>
    </div>
    <section className="matches-width" id="live">
      <div className="match-tools">
        <div className="filters" role="group" aria-label="Filter matches">
          {tabs.map(([status, Icon]) => <button key={status} type="button" aria-pressed={selected === status}
            onClick={() => setSelected(status)}>
            <Icon size={19} />{status[0].toUpperCase() + status.slice(1)}
            {!feed.loading && !feed.error && <span>{filtered[status].data.length}</span>}
          </button>)}
        </div>
        <label className="match-search"><Search size={19} />
          <input type="search" aria-label="Search matches" placeholder="Search team, tournament or venue..."
            value={search} onChange={event => setSearch(event.target.value)} />
        </label>
        <div className="formats" role="group" aria-label="Match format">
          {['All', 'T20', 'ODI', 'TEST'].map(type => <button key={type} type="button"
            aria-pressed={format === type} onClick={() => setFormat(type)}>{type === 'TEST' ? 'Test' : type}</button>)}
        </div>
      </div>
      <div className="match-caption" aria-live="polite">
        <h2>{selected.toUpperCase()} MATCHES</h2>
        {selected === 'live' && !feed.loading && !feed.error &&
          <p>{feed.notice || (sync && `Last updated ${sync.date} · ${sync.time}`)}</p>}
      </div>
      <MatchGrid key={JSON.stringify([selected, format, query])} feed={feed} status={selected} size={6} card={DashboardCard} />
    </section>
  </main>
}
