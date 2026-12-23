import { useMatches } from '../hooks/useMatches'
import HeroSection from '../components/home/HeroSection'
import { LiveMatchesSection, UpcomingMatchesSection, RecentResultsSection } from '../components/home/MatchSections'
import { FeaturedDemoSection, LeaderboardPreview } from '../components/home/Promos'

export default function Home() {
  const feeds = useMatches()
  return <main>
    <HeroSection feeds={feeds} />
    <div className="wrap">
      <LiveMatchesSection feeds={feeds} />
      <FeaturedDemoSection match={feeds.demo} state={feeds.demoState} />
      <UpcomingMatchesSection feed={feeds.upcoming} />
      <RecentResultsSection feed={feeds.completed} />
      <LeaderboardPreview feed={feeds.leaderboard} />
    </div>
  </main>
}
