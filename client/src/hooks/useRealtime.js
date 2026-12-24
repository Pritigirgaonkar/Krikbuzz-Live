import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { hub, urls } from '../services/live'
import { nativeChannel } from '../services/realtime'
import { deliveryStream } from '../services/deliveryStream'
import { loadSince } from '../services/matchService'
import { errorMessage } from '../services/api'

export function useConnection() {
  return useSyncExternalStore(hub.observe, hub.snapshot)
}

export function useRooms(matches) {
  const ids = [...new Set(matches.map(m => m._id || m.id))].sort().join(',')
  useEffect(() => {
    const leave = ids.split(',').filter(Boolean).map(hub.join)
    return () => leave.forEach(fn => fn())
  }, [ids])
}

export function useDeliveries({ id, _id, demoStart, status, updatedAt }) {
  const floor = Number.isSafeInteger(demoStart) && demoStart > 0 ? demoStart - 1 : 0
  const room = _id || id
  const key = ['balls', urls.ws, room, floor].join(':')
  const upcoming = status === 'upcoming'
  const [attempt, retry] = useState(0)
  const [state, publish] = useState({})
  const fallback = useRef(null)
  useEffect(() => {
    if (upcoming) return
    const controller = new AbortController()
    const { signal } = controller
    const stream = deliveryStream(floor, key)
    let busy, timer, queued, connected, hydrated, journal
    function render() {
      if (hydrated) publish({ key, attempt, data: stream.data(), gap: stream.gap })
    }
    function apply(event, payload) {
      if (event === 'ballCommentary') stream.comment(payload)
      else stream.merge(payload, event === 'correction')
    }
    function accept(event, payload) {
      journal?.push([event, payload])
      apply(event, payload)
      render()
      if (!busy && (!hydrated || stream.gap)) schedule(250)
    }
    function schedule(delay) {
      if (!timer) timer = setTimeout(() => read(false), delay)
    }
    async function read(full) {
      if (signal.aborted) return
      if (busy) { queued = true; return }
      clearTimeout(timer)
      timer = null
      busy = true
      journal = []
      try {
        const rows = await loadSince(id, full ? floor : stream.cursor, signal)
        if (signal.aborted) return
        stream.merge(rows, full, true)
        // Corrections and commentary received mid-request win over its snapshot.
        for (const [event, payload] of journal) apply(event, payload)
        hydrated = true
        render()
      } catch (error) {
        if (signal.aborted) return
        if (!hydrated) publish({ key, attempt, error: errorMessage(error), data: [] })
        else schedule(5000)
      }
      journal = null
      busy = false
      if (queued) { queued = false; read(true) }
      else if (stream.gap) schedule(5000)
    }
    fallback.current = () => { if (!connected && !busy) read(true) }
    const stop = hub.subscribe((event, payload) => {
      if (payload.matchId !== room) return
      if (event === 'ballCommentary') accept(event, payload)
      if (event === 'ballCorrection' && Array.isArray(payload.balls)) accept('correction', payload.balls)
      if (event === 'ballUpdate' && Array.isArray(payload.balls)) accept('ball', payload.balls)
    })
    hub.status(key, 'Disconnected')
    let close
    function connect() {
      if (signal.aborted) return
      close = nativeChannel({
      url: () => urls.ws + '?matchId=' + encodeURIComponent(id) + '&since=' + stream.cursor,
      status(value) {
        connected = value === 'Connected'
        hub.status(key, value)
      },
      opened(reconnect) { if (reconnect) read(true) },
      receive(ball) {
        if (ball.matchId !== id || !['correction', 'ball'].includes(ball.type)) return
        if (ball.seq > stream.cursor || ball.type === 'correction') hub.invalidate()
        accept(ball.type, [ball])
      }
      })
    }
    read(true).then(connect)
    return () => {
      controller.abort()
      clearTimeout(timer)
      close?.()
      stop()
      hub.status(key, null)
      fallback.current = null
    }
  }, [key, id, room, floor, upcoming, attempt, fallback])
  useEffect(() => { fallback.current?.() }, [updatedAt, fallback])
  if (upcoming) return { data: [] }
  const current = state.key === key && state.attempt === attempt
  return { ...(current ? state : { loading: true, data: [] }), retry: () => retry(n => n + 1) }
}
