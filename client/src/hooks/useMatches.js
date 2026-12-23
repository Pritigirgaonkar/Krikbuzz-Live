import { useEffect, useState } from 'react'
import { errorMessage } from '../services/api'
import { loadMatches, watchMatches } from '../services/matchService'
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
        if (!signal.aborted) setState({ data })
      } catch (error) {
        if (refresh && (error.response?.status >= 500 || ['ERR_NETWORK', 'ECONNABORTED'].includes(error.code))) {
          next = retryDelay
          retryDelay = Math.min(30000, retryDelay * 2)
        }
        if (!signal.aborted) setState({ error: errorMessage(error), data: [] })
      }
      reading = false
      if (!signal.aborted && next) timer = setTimeout(read, queued ? 0 : next)
      queued = false
    }
    read()
    subscribe?.(read, signal)
    return () => {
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
  const feed = useFeed(loadMatches, null, 30000, watchMatches)
  const leaderboard = useFeed(loadLeaders, null, 60000)
  const matches = feed.data.matches ?? []
  const info = feed.data.liveFeed
  const notice = ({
    disabled: 'Live updates are switched off.',
    starting: 'Checking for live matches…',
    stale: 'Live scores are out of date.',
    partial: 'Some live scores are unavailable.',
    unavailable: 'Live updates are temporarily unavailable.'
  })[info?.state ?? 'unavailable']
  const active = new Set(info?.activeIds)
  const live = ordered(matches, 'live', Date.now()).filter(m => active.has(m.providerMatchId))
  const now = Date.now()
  const stored = matches.find(m => m.id === 'demo')
  const demo = stored?.status === 'live' && !(startTime(stored.updatedAt) > now - 30000)
    ? { ...stored, status: 'snapshot' } : stored
  return {
    live: { ...feed, data: live, notice, lastSuccess: info?.lastSuccess },
    upcoming: { ...feed, data: ordered(matches, 'upcoming', now) },
    completed: { ...feed, data: ordered(matches, 'completed', now) },
    leaderboard, demo,
    demoState: feed }
}
