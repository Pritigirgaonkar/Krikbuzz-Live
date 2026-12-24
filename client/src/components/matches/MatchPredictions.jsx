import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, CheckCircle2, Target, Trophy } from 'lucide-react'
import { useAuth } from '../../auth/AuthContext'
import { watchPersonal } from '../../services/live'
import { useFeed } from '../../hooks/useMatches'
import { loadPredictions, submitPrediction } from '../../services/predictionService'
import { formatOvers, matchPath } from '../../utils/match'
import { matchStats, outcome, predictionWindow } from '../../utils/predictions'
import { Button, FeedState } from '../common/UI'
import './predictions.css'

const options = [['0-5', 'Low'], ['6-10', 'Moderate'], ['11+', 'High']]
const bucketLabel = bucket => bucket.replace('-', '–') + ' Runs'

function Rules() {
  return <aside className="md-box picks-rules">
    <h3><Trophy size={19} />Scoring rules</h3>
    <dl>
      <div><dt>Exact prediction</dt><dd>+10 points</dd></div>
      <div><dt>Adjacent prediction</dt><dd>+3 points</dd></div>
      <div><dt>Incorrect prediction</dt><dd>0 points</dd></div>
    </dl>
    <p>One prediction per fan per over. Predictions lock when the first delivery starts, including a wide or no-ball.</p>
  </aside>
}

export function PredictionStats({ stats }) {
  return stats ? <dl className="picks-stats">
      <div><dt>Total predictions</dt><dd>{stats.total}</dd></div>
      <div><dt>Correct predictions</dt><dd>{stats.correct}</dd></div>
      <div><dt>Accuracy · settled</dt><dd>{stats.accuracy}</dd></div>
      <div><dt>Total points</dt><dd>{stats.points}</dd></div>
    </dl> : <p>Complete statistics are unavailable.</p>
}

export function PredictionHistory({ rows, matchLabel }) {
  return <section className="md-box picks-history">
      <h3>My Prediction History</h3>
      {!rows.length ? <p>{matchLabel ? 'No predictions in this view.' : 'No predictions for this match yet.'}</p> :
        <div className="picks-scroll" role="region" aria-label="Prediction history" tabIndex={0}>
          <table>
            <thead><tr>{matchLabel && <th>Match</th>}<th>Innings</th><th>Over</th><th>Prediction</th><th>Actual runs</th><th>Status</th><th>Points</th></tr></thead>
            <tbody>{rows.map(row => {
              const result = outcome(row)
              const scored = ['Correct', 'Adjacent', 'Incorrect'].includes(result)
              return <tr key={row._id || row.id || [row.match, row.demoCycle, row.innings, row.over].join(':')}>
                {matchLabel && <td data-label="Match">{matchLabel(row)}</td>}
                <td data-label="Innings">{row.innings}</td><td data-label="Over">{row.over + 1}</td><td data-label="Prediction">{bucketLabel(row.bucket)}</td>
                <td data-label="Actual runs">{scored ? row.actualRuns ?? '—' : '—'}</td>
                <td data-label="Status"><span className="pick-status" data-state={result}>{result}</span></td>
                <td data-label="Points">{scored ? row.points : '—'}</td>
              </tr>
            })}</tbody>
          </table>
        </div>}
    </section>
}

function submissionError(error) {
  const status = error.response?.status
  if (status === 401) return 'Session expired. Please log in again.'
  if (status === 403) return 'Only fans can submit predictions.'
  if (status === 409 && /already submitted/i.test(error.response.data?.message)) return 'You already submitted a prediction for this over.'
  if (status === 409 && /already started|closed/i.test(error.response.data?.message)) return 'This over has started. Predictions are locked.'
  if (status === 400) return 'The server has closed predictions for this over or format.'
  if (status === 404) return 'Match not found.'
  return 'Submission could not be confirmed. Check your match history before trying again.'
}

function PredictionPanel({ match, play, balls, user, expired }) {
  const fan = user?.role === 'fan'
  const history = useFeed(loadPredictions, fan ? match.id : null, 0, fan ? watchPersonal : undefined)
  const [pick, setPick] = useState(null)
  const [pending, setPending] = useState(false)
  const [saved, setSaved] = useState(null)
  const [error, setError] = useState('')
  const request = useRef(null)
  useEffect(() => () => request.current?.abort(), [])
  const { reason, innings, over } = predictionWindow(match, play, balls)
  const choice = pick?.innings === innings && pick?.over === over ? pick?.bucket : null
  const rows = saved && !history.data.some(row => row.innings === saved.innings && row.over === saved.over) ? [saved, ...history.data] : history.data
  const prior = rows.find(row => row.innings === innings && row.over === over)
  const ready = !reason && !prior && !error && !history.loading && !history.error && fan
  const settled = prior?.isScored || (match.status === 'completed' && rows.length > 0 &&
    rows.every(row => row.isScored || row.settlementStatus === 'cancelled'))
  const state = settled ? 'Settled' : ready && !pending ? 'Open' : 'Locked'
  const score = play.inning?.score
  const selected = prior?.bucket || choice
  async function submit() {
    if (!ready || !choice || request.current) return
    const controller = new AbortController()
    request.current = controller
    setPending(true)
    try {
      const prediction = await submitPrediction(match.id, { innings, over, bucket: choice }, controller.signal)
      if (!controller.signal.aborted) setSaved(prediction)
    } catch (failure) {
      if (!controller.signal.aborted) setError(submissionError(failure))
    } finally {
      if (!controller.signal.aborted) setPending(false)
      request.current = null
    }
  }
  return <>
    <div className="picks-grid">
      <section className="md-box picks-card">
        <h3><Target size={20} />Next Over Prediction
          <span className="pick-status" data-state={state}>{state}</span>
        </h3>
        {match.status !== 'upcoming' && <dl className="picks-context">
          <div><dt>Innings</dt><dd>{match.currentInnings ?? '—'}</dd></div>
          <div><dt>Current over</dt><dd>{formatOvers(score?.legalBalls) ?? '—'}</dd></div>
          <div><dt>Target over</dt><dd>{over == null ? '—' : over + 1}</dd></div>
          <div><dt>{play.inning?.battingTeam || 'Score'}</dt>
            <dd>{score?.runs != null && score.wickets != null ? score.runs + '/' + score.wickets : '—'}</dd></div>
        </dl>}
        {reason && <p>{reason}</p>}
        {match.status === 'live' && <div className="picks-options" role="group" aria-label="Choose a runs range">
          {options.map(([bucket, label]) => <button key={bucket} type="button" aria-pressed={selected === bucket}
            disabled={!ready || pending} onClick={() => setPick({ innings, over, bucket })}>
            <strong>{bucketLabel(bucket)}</strong><small>{label}-scoring over</small>
          </button>)}
        </div>}
        {!user ? <>
          {expired && <p role="alert">Your session ended. Please log in again.</p>}
          <Button to="/login" state={{ from: matchPath(match) + '#predictions' }}>Login to Predict</Button>
        </> : !fan ? <p>Only fans can submit predictions.</p> : <>
          {error && <p role="alert">{error} <a className="retry" href={matchPath(match) + '#predictions'}>Refresh match</a></p>}
          {saved && saved.over === over && saved.innings === innings ? <p role="status" className="pick-success"><CheckCircle2 size={17} />Prediction confirmed for over {saved.over + 1}.</p>
            : prior ? <p>You already submitted a prediction for this over.</p> : null}
          {match.status === 'live' && !prior && <>
            <Button disabled={!ready || !choice || pending} onClick={submit}>{pending ? 'Submitting…' : 'Submit Prediction'}</Button>
            {ready && <p>The server checks the over again when you submit.</p>}
          </>}
        </>}
        {balls.error && match.status === 'live' && <button className="retry" onClick={balls.retry}>Retry deliveries</button>}
      </section>
      <Rules />
    </div>
    {fan && (history.loading || history.error
      ? <FeedState feed={history} count={2} />
      : <><PredictionStats stats={matchStats(rows)} /><PredictionHistory rows={rows} /></>)}
  </>
}

export default function MatchPredictions({ match, play, balls, select }) {
  const { user } = useAuth()
  const [signedIn] = useState(Boolean(user))
  useEffect(() => {
    document.getElementById('match-tab-Predictions')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  }, [])
  return <section className="md-shell picks">
    <div className="picks-title">
      <h2>Predictions</h2>
      {match.isDemo && <span className="demo-tag">Demo predictions</span>}
      <button type="button" className="text-link" onClick={() => select('Overview')}><ArrowLeft size={16} />Back to Overview</button>
    </div>
    <PredictionPanel key={user?.id || 'guest'} match={match} play={play} balls={balls} user={user} expired={signedIn && !user} />
  </section>
}
