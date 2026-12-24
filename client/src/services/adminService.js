import { api } from './api'

export async function loadHealth(_, signal) {
  const { data } = await api.get('/health', { signal })
  if (data?.status !== 'ok') throw Error('Health check failed')
  return [data.status]
}

export async function startDemo(match) {
  if (match.id !== 'demo' || !match.isDemo || match.provider === 'sportmonks') throw Error('Demo required')
  const { status, data } = await api.post('/matches/demo/simulate', null, { protected: true })
  if (status !== 200 || data?.matchId !== match.id || data.status !== 'live') throw Error('Start unconfirmed')
}
