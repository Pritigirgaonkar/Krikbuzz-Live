import { api } from './api'

export async function loadMatches(status, signal) {
  const { data } = await api.get('/matches', { params: { status }, signal })
  if (!Array.isArray(data?.matches)) throw Error('Missing match list')
  return data
}

// Each completed worker cycle invalidates the same REST snapshot used on reload.
export function watchMatches(refresh, signal) {
  const url = new URL(api.defaults.baseURL, window.location.href)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.pathname = url.pathname.replace(/\/api$/, '/ws/feed')
  let socket, timer, wait = 1000
  function connect() {
    socket = new WebSocket(url)
    socket.onopen = () => {
      if (wait > 1000) refresh()
      wait = 1000
    }
    socket.onmessage = event => {
      if (JSON.parse(event.data).type === 'feedUpdate') refresh()
    }
    socket.onclose = () => {
      if (!signal.aborted) timer = setTimeout(connect, wait)
      wait = Math.min(wait * 2, 30000)
    }
  }
  signal.addEventListener('abort', () => {
    clearTimeout(timer)
    socket?.close()
  }, { once: true })
  connect()
}

export async function loadBalls({ id, demoStart }, signal) {
  const since = Number.isSafeInteger(demoStart) && demoStart > 0 ? demoStart - 1 : 0
  const { data } = await api.get('/matches/' + encodeURIComponent(id) + '/balls', { params: { since }, signal })
  if (!Array.isArray(data?.balls)) throw Error('Missing deliveries')
  return data.balls.slice(-6)
}
