import { io } from '../vendor/socket.io-4.8.4.mjs'
import { api } from './api'
import { createHub, endpoints, matchUpdates } from './realtime'

export const urls = endpoints(api.defaults.baseURL, window.location.href)
export const hub = createHub(io, urls)

// Coalesce events from one commit before re-reading the authoritative snapshot.
function watch(events, feed = false) {
  return refresh => {
    let timer
    const stop = hub.subscribe(event => {
      if (events.includes(event)) timer ??= setTimeout(() => {
        timer = undefined
        refresh()
      }, 60)
    })
    const disconnect = feed && hub.feed()
    return () => {
      clearTimeout(timer)
      stop()
      if (disconnect) disconnect()
    }
  }
}
export const watchMatches = watch(matchUpdates, true)
export const watchChat = watch(['joinedMatch'])
export const watchBoard = watch(['connected', 'joinedMatch', 'leaderboardUpdate', 'globalLeaderboardUpdate'])
export const watchPersonal = watch(['connected', 'predictionSettled', 'userPointsUpdated'])
