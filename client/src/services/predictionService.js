import { api } from './api'

const path = id => '/matches/' + encodeURIComponent(id) + '/predictions'

export async function loadPredictions(id, signal) {
  if (!id) return []
  return historyPages(path(id) + '/me', signal)
}

export async function loadPersonalHistory(_, signal) {
  return historyPages('/predictions/me', signal)
}

export async function loadPersonalStats(_, signal) {
  const { data } = await api.get('/predictions/me/stats', { protected: true, signal })
  const stats = data?.stats
  if (!stats || ![stats.totalPredictions, stats.correctPredictions, stats.points, stats.accuracy].every(Number.isFinite)) {
    throw Error('Incomplete statistics')
  }
  return { total: stats.totalPredictions, correct: stats.correctPredictions, points: stats.points,
    accuracy: stats.settledPredictions === 0 ? '—' : stats.accuracy + '%' }
}

async function historyPages(url, signal) {
  const rows = []
  const seen = new Set()
  const limit = 100
  for (let page = 1; ; page++) {
    const { data } = await api.get(url, { protected: true, signal, params: { page, limit } })
    if (!Array.isArray(data?.predictions)) throw Error('Invalid prediction history')
    for (const prediction of data.predictions) {
      if (!Number.isInteger(prediction.innings) || !Number.isInteger(prediction.over) ||
          !['0-5', '6-10', '11+'].includes(prediction.bucket)) throw Error('Invalid prediction')
      const key = prediction._id || [prediction.match, prediction.demoCycle, prediction.innings, prediction.over].join(':')
      if (seen.has(key)) throw Error('Inconsistent prediction history')
      seen.add(key)
      rows.push(prediction)
    }
    if (data.predictions.length < limit) return rows
  }
}

export async function submitPrediction(id, pick, signal) {
  const { status, data } = await api.post(path(id), pick, { protected: true, signal })
  const saved = data?.prediction
  if (status !== 201 || !saved?.id || saved.innings !== pick.innings ||
      saved.over !== pick.over || saved.bucket !== pick.bucket) throw Error('Unconfirmed prediction')
  return saved
}
