import { ArrowRight, Crown, Trophy, FlaskConical, ShieldCheck } from 'lucide-react'
import { Button, FeedState } from '../common/UI'
import TeamLogo, { unconfirmed } from '../matches/TeamLogo'
import { formatType, initials, matchPath, scoresFor } from '../../utils/match'

export function FeaturedDemoSection({ match, state }) {
  const hasInnings = Boolean(match?.innings?.length)
  return <section className="promo arena">
    <img className="arena-art" loading="lazy" src="/images/ball.webp" alt="A red leather cricket ball on the outfield under stadium lights" />
    <span className="demo-tag"><FlaskConical size={13} /> Demo Match</span>
    <div className="promo-copy">
      <p className="eyebrow">Practice Arena{match?.matchType && ' · ' + formatType(match.matchType)}</p>
      <h2>New here? <em>Take a free swing.</em></h2>
      <p>Explore the match centre and see how predictions work. Use this simulated fixture to practice calling the next over.</p>
      {match ? <div className="arena-card">
        {[match.teamA, match.teamB].map((team, i) => {
          const scores = scoresFor(match, team)
          return <div className="arena-row" key={i}>
            <TeamLogo team={team} rectangular />
            <strong>{unconfirmed(team) ? 'To Be Confirmed' : team.name}</strong>
            <div className="arena-score">
              {scores.length ? scores.map(({ total, overs }, index) =>
                <div key={index}>{total}{overs && <small>{overs} ov</small>}</div>
              ) : <small>{!hasInnings ? 'No score yet' : i === 1 && match.currentInnings === 1 &&
                match.status !== 'completed' ? 'Yet to bat' : 'Score unavailable'}</small>}
            </div>
          </div>
        })}
      </div> : <FeedState compact feed={state} empty="Demo match unavailable." />}
      <div className="arena-actions">
        {match && <Button tone="gold" to={matchPath(match)}>Match Details <ArrowRight size={15} /></Button>}
        <small><ShieldCheck size={15} /> Practice predictions may count toward rankings.</small>
      </div>
      <small>{match && !hasInnings ? 'Awaiting the first demo delivery' :
        match?.status === 'snapshot' ? 'Saved demo snapshot' : 'Practice fixture'} · Simulated cricket only.</small>
    </div>
  </section>
}

export function LeaderboardPreview({ feed }) {
  return <section id="leaderboard" className="promo league">
    <div className="promo-copy">
      <p className="eyebrow"><Trophy size={15} /> Prediction League</p>
      <h2>Sharper than the <em>commentators?</em></h2>
      <p>Predict the next over, earn points and compete with cricket fans across the platform.</p>
      <Button to="/leaderboard" tone="gold">View Leaderboard <ArrowRight size={16} /></Button>
    </div>
    <Podium feed={feed} />
  </section>
}

export function Podium({ feed }) {
  const podium = feed.data.slice(0, 3).sort((a, b) => [2, 1, 3].indexOf(a.rank) - [2, 1, 3].indexOf(b.rank))
  return <div className="podium">
      <FeedState compact feed={feed} empty="No ranked predictors yet.">
        {podium.map(({ rank, user, totalPoints }) => <div className={'place rank' + rank} key={user.id}>
          {rank === 1 && <Crown size={26} />}
          <span className="avatar">{initials(user.name)}</span>
          <strong title={user.name}>{user.name}</strong>
          <span>{totalPoints} pts</span>
          <b aria-label={'Rank ' + rank}>{rank}</b>
        </div>)}
      </FeedState>
    </div>
}
