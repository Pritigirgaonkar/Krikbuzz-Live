import { api } from './api'

export async function loadLeaders(_, signal) {
  const { data } = await api.get('/leaderboard', { signal })
  if (!Array.isArray(data?.leaderboard)) throw Error('Missing leaderboard')
  return data.leaderboard.filter(row => row.user?.name && Number.isFinite(row.totalPoints)
    && Number.isInteger(row.rank) && row.rank > 0 && row.rank <= 3).slice(0, 3)
}
