import { api } from './api'

export async function loadMatches(status, signal) {
  const { data } = await api.get('/matches', { params: { status }, signal })
  if (!Array.isArray(data?.matches)) throw Error('Missing match list')
  return data
}

export async function loadMatch(id, signal) {
  if (id !== 'demo' && !/^[a-f\d]{24}$/i.test(id)) return []
  const { matches, liveFeed } = await loadMatches(null, signal)
  const match = matches.find(item => item.id === id.toLowerCase())
  return match ? [{ match, liveFeed }] : []
}

export async function loadDeliveries({ id, demoStart, status }, signal) {
  if (status === 'upcoming') return []
  const since = Number.isSafeInteger(demoStart) && demoStart > 0 ? demoStart - 1 : 0
  return loadSince(id, since, signal)
}

export async function loadSince(id, since, signal) {
  const { data } = await api.get('/matches/' + encodeURIComponent(id) + '/balls', { params: { since }, signal })
  if (!Array.isArray(data?.balls)) throw Error('Missing deliveries')
  return data.balls
}

export async function loadBalls(match, signal) {
  return (await loadDeliveries(match, signal)).slice(-6)
}

export async function loadChat(id, signal) {
  const { data } = await api.get('/matches/' + encodeURIComponent(id) + '/chat', { signal })
  if (!Array.isArray(data?.messages)) throw Error('Missing messages')
  return data.messages.filter(message => message.moderationStatus === 'approved')
}

export async function sendChat(id, text, signal) {
  const { status, data } = await api.post('/matches/' + encodeURIComponent(id) + '/chat',
    { text }, { protected: true, signal })
  const chat = data?.chat
  if (status !== 201 || !chat?.id || chat.moderationStatus !== 'approved' ||
      typeof chat.text !== 'string' || !chat.text.trim()) throw Error('Chat not confirmed')
  return chat
}

export async function askMatch(id, question, signal) {
  const { data } = await api.post('/matches/' + encodeURIComponent(id) + '/ask',
    { question }, { protected: true, signal })
  if (typeof data?.answer !== 'string' || !data.answer.trim()) throw Error('Answer unavailable')
  return data.answer
}
