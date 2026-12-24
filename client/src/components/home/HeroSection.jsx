import { ArrowRight, ArrowUpRight, Radio, Trophy } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button, FeedState } from '../common/UI'
import { MatchStatus, MatchSummary } from '../matches/MatchCard'
import { matchPath } from '../../utils/match'

function Ticker({ live, demo, demoState }) {
  const match = live.data.find(m => !m.isDemo) || demo || live.data[0]
  const feed = live.loading || live.error ? live : demoState
  return <div className="ticker">
    {match ? <>
      <div className="flex items-center gap-2">{match.isDemo && <span className="demo-tag">Demo</span>}<MatchStatus match={match} /></div>
      <MatchSummary match={match} compact />
      <Link className="text-link" to={matchPath(match)}>View Match <ArrowUpRight size={15} /></Link>
    </> : <FeedState compact feed={feed} empty={live.notice || 'No live matches right now.'} />}
  </div>
}

export default function HeroSection({ feeds }) {
  return <section className="hero" id="home">
    <img className="stadium" src="/images/stadium.webp"
      srcSet="/images/stadium-small.webp 896w, /images/stadium.webp 1664w"
      sizes="(max-width: 767px) 896px, 100vw" alt="" fetchPriority="high" />
    <div className="wrap relative">
      <p className="kicker"><Radio size={18} /> Live cricket. Real insights.</p>
      <h1>Every ball.<br />Every roar.<br /><em>Live.</em></h1>
      <p className="intro">Follow every delivery, predict the next over, and climb the leaderboard with cricket fans.</p>
      <div className="hero-actions flex flex-wrap gap-3">
        <Button to="/#live">Explore Live Matches <ArrowRight size={17} /></Button>
        <Button tone="outline" to="/my-predictions"><Trophy size={16} /> Join Prediction League</Button>
      </div>
      <Ticker live={feeds.live} demo={feeds.demo} demoState={feeds.demoState} />
    </div>
  </section>
}
