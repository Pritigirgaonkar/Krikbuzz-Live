import { useEffect, useState } from 'react'
import { errorMessage } from '../services/api'
import { useRooms } from './useRealtime'
import { watchMatches, watchBoard } from '../services/live'
import { loadMatches } from '../services/matchService'
import { loadLeaders } from '../services/leaderboardService'
import { ordered, startTime } from '../utils/match'

export function useFeed(loader, key, refresh = 0, subscribe) {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState({ loading: true, data: [] })
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let timer
    let retryDelay = 5000
    let reading = false
    let queued = false
    async function read() {
      if (signal.aborted) return
      if (reading) {
        queued = true
        return
      }
      clearTimeout(timer)
      reading = true
      let next = refresh
      try {
        const data = await loader(key, signal)
        retryDelay = 5000
        // A steady stream of invalidations must not starve a slower score request.
        if (!signal.aborted && (!queued || subscribe === watchMatches)) setState({ data })
      } catch (error) {
        if (refresh && (error.response?.status >= 500 || ['ERR_NETWORK', 'ECONNABORTED'].includes(error.code))) {
          next = retryDelay
          retryDelay = Math.min(30000, retryDelay * 2)
        }
        if (!signal.aborted && !queued) setState(old => subscribe && old.data.length && ![401, 403].includes(error.response?.status)
          ? { ...old, stale: true } : { error: errorMessage(error), data: [] })
      }
      reading = false
      if (!signal.aborted && (next || queued)) timer = setTimeout(read, queued ? 0 : next)
      queued = false
    }
    read()
    const stop = subscribe?.(read, signal)
    return () => {
      stop?.()
      controller.abort()
      clearTimeout(timer)
    }
  }, [loader, key, attempt, refresh, subscribe])
  return { ...state, retry() {
    setState({ loading: true, data: [] })
    setAttempt(n => n + 1)
  } }
}

export function useMatches() {
  const feeds = useMatchFeeds()
  const leaderboard = useFeed(loadLeaders, null, 60000, watchBoard)
  return { ...feeds, leaderboard }
}

// A connected transport alone says nothing about the simulator. Expire the
// last committed update even if the next refresh fails or no more events arrive.
export function useDemoLive(match) {
  const stamp = match?.isDemo && match.status === 'live' ? startTime(match.updatedAt) : NaN
  const [expired, setExpired] = useState(null)
  useEffect(() => {
    if (!Number.isFinite(stamp)) return
    const timer = setTimeout(() => setExpired(stamp), Math.max(0, stamp + 30000 - Date.now()))
    return () => clearTimeout(timer)
  }, [stamp])
  return Number.isFinite(stamp) && expired !== stamp && stamp > Date.now() - 30000
}

export function useMatchFeeds() {
  const feed = useFeed(loadMatches, null, 30000, watchMatches)
  const matches = feed.data.matches ?? []
  const info = feed.data.liveFeed
  const notice = ({
    disabled: 'Automatic live updates paused',
    starting: 'Checking for live matches…',
    stale: 'Live scores are out of date.',
    partial: 'Some live scores are unavailable.',
    unavailable: 'Live updates are temporarily unavailable.'
  })[info?.state ?? 'unavailable']
  const active = new Set(info?.activeIds)
  const now = Date.now()
  const candidates = ordered(matches, 'live', now)
  const live = info?.state === 'disabled'
    ? candidates.filter(m => startTime(m.updatedAt) >= startTime(m.matchDate) && startTime(m.updatedAt) <= now)
      .map(m => ({ ...m, snapshotAt: m.updatedAt }))
    : candidates.filter(m => active.has(m.providerMatchId))
  const stored = matches.find(m => m.id === 'demo')
  useRooms(matches.filter(m => m.id === 'demo' || m.status === 'live' || (m.status === 'upcoming' && startTime(m.matchDate) > now)))
  const demoLive = useDemoLive(stored)
  const demo = stored?.status === 'live' && !demoLive
    ? { ...stored, status: 'snapshot' } : stored
  return {
    live: { ...feed, data: live, notice, lastSuccess: info?.lastSuccess },
    upcoming: { ...feed, data: ordered(matches, 'upcoming', now) },
    completed: { ...feed, data: ordered(matches, 'completed', now) },
    demo,
    demoState: feed }
}
