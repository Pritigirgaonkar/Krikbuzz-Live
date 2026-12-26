import test from 'node:test'
import assert from 'node:assert/strict'
import { createHub, endpoints, nativeChannel } from '../src/services/realtime.js'
import { deliveryStream, mergeChat } from '../src/services/deliveryStream.js'
import { predictionWindow } from '../src/utils/predictions.js'

const matchId = 'a'.repeat(24)
const urls = endpoints('http://example.test/site/api', 'https://example.test')

test('contiguous cursor, gap recovery, correction, duplicate replay and demo rollover', t => {
  const storage = new Map([['one', '9']])
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original)
    else delete globalThis.sessionStorage
  })
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value)
  } })
  const stream = deliveryStream(5, 'one')
  stream.merge([{ seq: 6 }, { seq: 8 }])
  assert.equal(stream.cursor, 6)
  assert.ok(stream.gap)
  assert.deepEqual(stream.data(), [{ seq: 6 }])
  stream.merge([{ seq: 7 }, { seq: 8 }, { seq: 9 }])
  stream.merge([{ seq: 8, runs: 4 }], true)
  stream.merge([{ seq: 8, runs: 0 }, { seq: 10 }])
  stream.comment({ seq: 8, commentary: 'Four' })
  assert.deepEqual(stream.data().map(b => b.seq), [6, 7, 8, 9, 10])
  assert.equal(stream.data()[2].runs, 4)
  assert.equal(stream.data()[2].commentary, 'Four')
  assert.equal(storage.get('one'), '10')
  assert.equal(stream.gap, false)
  assert.equal(deliveryStream(0, 'two').cursor, 0)
  const next = deliveryStream(10, 'new')
  next.merge(stream.data())
  assert.deepEqual(next.data(), [])
})

test('early commentary waits for its sequence without advancing the demo cursor', () => {
  const stream = deliveryStream(10, 'demo')
  stream.comment({ seq: 10, commentary: 'Previous cycle' })
  stream.comment({ seq: 12, commentary: 'Four' })
  assert.equal(stream.cursor, 10)
  assert.equal(stream.gap, true)
  stream.merge([{ seq: 12, runs: 4 }])
  assert.deepEqual(stream.data(), [])
  stream.merge([{ seq: 11 }, { seq: 12 }])
  assert.equal(stream.gap, false)
  assert.deepEqual(stream.data(), [{ seq: 11 }, { seq: 12, runs: 4, commentary: 'Four' }])
})

test('WSS reconnect reads latest cursor and cancels backoff on cleanup', t => {
  assert.equal(urls.ws, 'wss://example.test/site/ws')
  assert.equal(urls.path, '/site/socket.io')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const sockets = [], states = []
  let cursor = 0
  class Socket {
    constructor(url) { this.url = url; sockets.push(this) }
    close() { this.onclose({ code: 1000 }) }
  }
  const stop = nativeChannel({ Socket, url: () => urls.ws + '?since=' + cursor,
    receive: row => { cursor = row.seq }, status: state => states.push(state) })
  sockets[0].onopen()
  sockets[0].onmessage({ data: '{"seq":7}' })
  sockets[0].close()
  t.mock.timers.tick(999)
  assert.equal(sockets.length, 1)
  t.mock.timers.tick(1)
  assert.ok(sockets[1].url.endsWith('since=7'))
  sockets[0].onmessage({ data: '{"seq":9}' })
  assert.equal(cursor, 7)
  sockets[1].onopen()
  assert.deepEqual(states, ['Connected', 'Reconnecting', 'Connected'])
  sockets[1].close()
  stop()
  t.mock.timers.tick(30000)
  assert.equal(sockets.length, 2)
})

test('one socket, room rejoin, moderation, private settlement isolation and logout', () => {
  const clients = [], events = [], joins = []
  const hub = createHub((origin, options) => {
    const client = { options, connected: true, active: true,
      on(name, fn) { if (name !== 'disconnect') this[name] = fn },
      emit(name, id) { joins.push([name, id]) },
      removeAllListeners() {}, disconnect() { this.connected = false } }
    clients.push(client)
    return client
  }, urls)
  hub.authenticate('isolated')
  const stop = hub.subscribe((event, payload) => events.push([event, payload]))
  const leave = hub.join(matchId), leaveAgain = hub.join(matchId)
  assert.equal(clients.length, 1)
  const first = clients[0]
  assert.equal(first.options.auth.token, 'isolated')
  assert.equal(joins.length, 1)
  first.connect()
  assert.equal(joins.length, 2)
  first.scoreUpdate({ matchId: 'b'.repeat(24) })
  first.newChatMessage({ matchId, moderationStatus: 'blocked' })
  first.predictionSettled({ matchId, points: 10 })
  first.userPointsUpdated({ matchId, pointsDelta: 10 })
  assert.deepEqual(events, [['connected', {}], ['predictionSettled', { matchId }], ['userPointsUpdated', { matchId }]])
  hub.authenticate(undefined)
  first.predictionSettled({ matchId })
  clients[1].predictionSettled({ matchId })
  assert.equal(events.length, 3)
  assert.deepEqual(clients[1].options.auth, {})
  clients[1].connect()
  leave()
  assert.equal(joins.at(-1)[0], 'joinMatch')
  leaveAgain()
  assert.equal(joins.at(-1)[0], 'leaveMatch')
  stop()
  assert.equal(hub.snapshot(), '')
  assert.equal(clients[1].connected, false)
})

test('chat acknowledgement and broadcast merge, first illegal ball locks over', () => {
  const chat = { id: '1', moderationStatus: 'approved' }
  assert.equal(mergeChat([{ ...chat, _id: '1' }], [chat, chat]).length, 1)
  const match = { status: 'live', currentInnings: 1, matchType: 'T20' }
  const play = { verified: true, inning: { score: { legalBalls: 6, wickets: 0 } } }
  const balls = { data: [] }
  assert.equal(predictionWindow(match, play, balls).over, 1)
  balls.data.push({ innings: 1, over: 1, isLegal: false })
  assert.equal(predictionWindow(match, play, balls).over, 2)
  match.status = 'completed'
  assert.ok(predictionWindow(match, play, balls).reason)
})
