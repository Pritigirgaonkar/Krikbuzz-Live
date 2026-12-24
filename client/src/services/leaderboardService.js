import { api } from './api'

export async function loadRankings(id, signal) {
  const path = id ? '/matches/' + encodeURIComponent(id) + '/leaderboard' : '/leaderboard'
  const { data } = await api.get(path, { signal, protected: Boolean(id) })
  if (!Array.isArray(data?.leaderboard)) throw Error('Missing leaderboard')
  return data.leaderboard.filter(row => row.user?.id && row.user.name && Number.isFinite(row.totalPoints)
    && Number.isInteger(row.rank) && row.rank > 0)
}

export async function loadLeaders(_, signal) {
  return (await loadRankings(null, signal)).filter(row => row.rank <= 3).slice(0, 3)
}
