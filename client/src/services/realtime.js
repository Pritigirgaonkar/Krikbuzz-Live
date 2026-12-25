export function endpoints(base, location) {
  const url = new URL(base, location)
  if (new URL(location).protocol === 'https:') url.protocol = 'https:'
  const origin = url.origin
  const prefix = url.pathname.replace(/\/api\/?$/, '').replace(/\/$/, '')
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return { origin, path: prefix + '/socket.io', ws: url.origin + prefix + '/ws' }
}

// Each transport owns one socket and one retry timer. Late callbacks from a
// previous connection cannot write into the replacement subscription.
export function nativeChannel({ url, receive, opened, status, Socket = WebSocket }) {
  let connection, timer, closed = false, delay = 1000
  function connect() {
    if (closed) return
    const ws = connection = new Socket(url())
    ws.onopen = () => {
      if (closed || ws !== connection) return
      status('Connected')
      opened?.(delay > 1000)
      delay = 1000
    }
    ws.onmessage = ({ data }) => {
      if (closed || ws !== connection) return
      let payload
      try { payload = JSON.parse(data) } catch { return }
      if (payload) receive(payload)
    }
    ws.onclose = ({ code }) => {
      if (closed || ws !== connection) return
      connection = null
      if (code === 1008) return status('Disconnected')
      status('Reconnecting')
      timer = setTimeout(connect, delay)
      delay = Math.min(delay * 2, 30000)
    }
  }
  connect()
  return () => {
    closed = true
    clearTimeout(timer)
    connection?.close()
  }
}

export const matchUpdates = ['feedUpdate', 'joinedMatch', 'ballUpdate', 'ballCorrection',
  'scoreUpdate', 'inningsUpdate', 'matchCompleted', 'inningsSummary']
const roomEvents = ['scoreUpdate', 'inningsUpdate', 'matchCompleted', 'inningsSummary', 'ballCorrection',
  'ballUpdate', 'ballCommentary', 'newChatMessage', 'leaderboardUpdate', 'joinedMatch']
const personal = ['predictionSettled', 'userPointsUpdated']
const globalEvent = 'globalLeaderboardUpdate'
const matchKey = id => typeof id === 'string' && /^(?:demo|[a-f\d]{24})$/i.test(id)

export function createHub(io, urls) {
  const listeners = new Set(), rooms = new Map(), states = new Map(), observers = new Set()
  let socket, token, stopFeed, feedUsers = 0
  function status(key, value) {
    if (value) states.set(key, value)
    else states.delete(key)
    for (const notify of observers) notify()
  }
  function snapshot() {
    const values = [...states.values()]
    if (!values.length) return ''
    if (values.includes('Disconnected')) return 'Disconnected'
    return values.includes('Reconnecting') ? 'Reconnecting' : 'Connected'
  }
  function dispatch(event, payload = {}) {
    for (const listener of listeners) listener(event, payload)
  }
  function open() {
    if (socket) return
    status('io', 'Disconnected')
    const client = socket = io(urls.origin, {
      path: urls.path, transports: ['websocket'], forceNew: true,
      auth: token ? { token } : {}, reconnectionDelay: 1000, reconnectionDelayMax: 30000
    })
    client.on('connect', () => {
      if (socket !== client) return
      status('io', 'Connected')
      for (const id of rooms.keys()) client.emit('joinMatch', id)
      dispatch('connected')
    })
    const lost = () => {
      if (socket === client) status('io', client.active ? 'Reconnecting' : 'Disconnected')
    }
    client.on('disconnect', lost)
    client.on('connect_error', lost)
    client.on('socketError', () => status('io', 'Disconnected'))
    for (const event of [...roomEvents, ...personal, globalEvent]) {
      client.on(event, payload => {
        if (client !== socket || !client.connected || !matchKey(payload?.matchId)) return
        if (personal.includes(event)) {
          if (!token) return
          // Personal events are invalidations only. Never expose picks or add deltas locally.
          dispatch(event, { matchId: payload.matchId })
        } else if (event === globalEvent || rooms.has(payload.matchId)) {
          if (event === 'newChatMessage' && payload.moderationStatus !== 'approved') return
          dispatch(event, payload)
        }
      })
    }
  }
  function close() {
    const old = socket
    socket = null
    old?.removeAllListeners()
    old?.disconnect()
    status('io', null)
  }
  function subscribe(listener) {
    listeners.add(listener)
    open()
    return () => {
      listeners.delete(listener)
      if (!listeners.size && !rooms.size) close()
    }
  }
  function join(id) {
    if (!matchKey(id)) return () => {}
    const count = rooms.get(id) || 0
    rooms.set(id, count + 1)
    open()
    if (!count && socket.connected) socket.emit('joinMatch', id)
    return () => {
      if (rooms.get(id) > 1) return rooms.set(id, rooms.get(id) - 1)
      rooms.delete(id)
      if (socket?.connected) socket.emit('leaveMatch', id)
      if (!listeners.size && !rooms.size) close()
    }
  }
  function feed() {
    if (++feedUsers === 1) {
      status('feed', 'Disconnected')
      stopFeed = nativeChannel({
        url: () => urls.ws + '/feed',
        status: value => status('feed', value),
        opened: retry => { if (retry) dispatch('feedUpdate') },
        receive: data => { if (data.type === 'feedUpdate') dispatch('feedUpdate') }
      })
    }
    return () => {
      if (--feedUsers === 0) {
        stopFeed()
        status('feed', null)
      }
    }
  }
  return {
    subscribe, join, feed, snapshot, status,
    invalidate() { dispatch('feedUpdate') },
    observe(fn) { observers.add(fn); return () => observers.delete(fn) },
    authenticate(next) {
      if (token === next) return
      token = next
      if (socket) { close(); open() }
    }
  }
}
