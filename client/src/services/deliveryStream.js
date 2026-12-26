// Never resume beyond data held in memory. A saved high-water mark is only
// evidence that a snapshot may be behind, never permission to skip history.
export function deliveryStream(floor, key) {
  const rows = new Map(), snapshot = new Set()
  const pendingComments = new Map()
  let cursor = floor, high = floor
  try {
    const saved = Number(sessionStorage.getItem(key))
    if (Number.isSafeInteger(saved) && saved > floor) high = saved
  } catch { /* Storage is optional. */ }

  function merge(batch, replace = false, fromRest = false) {
    const previous = cursor
    for (const ball of batch) {
      const seq = ball?.seq
      if (!Number.isSafeInteger(seq) || seq <= floor) continue
      if (fromRest) snapshot.add(seq)
      high = Math.max(high, seq)
      if (replace || !rows.has(seq)) rows.set(seq, ball)
      if (pendingComments.has(seq)) {
        rows.set(seq, { ...rows.get(seq), commentary: pendingComments.get(seq) })
        pendingComments.delete(seq)
      }
    }
    while (rows.has(cursor + 1)) cursor++
    if (cursor !== previous && cursor >= high) {
      try { sessionStorage.setItem(key, String(cursor)) } catch { /* Memory only. */ }
    }
  }
  return {
    merge,
    get cursor() { return cursor },
    get gap() { return high > cursor },
    data() { return [...rows.values()].filter(b => b.seq <= cursor || snapshot.has(b.seq)).sort((a, b) => a.seq - b.seq) },
    comment({ seq, commentary }) {
      if (!Number.isSafeInteger(seq) || seq <= floor || !commentary) return
      if (rows.has(seq)) rows.set(seq, { ...rows.get(seq), commentary })
      else {
        // The commentary socket can beat native delivery or REST hydration.
        pendingComments.set(seq, commentary)
        high = Math.max(high, seq)
      }
    }
  }
}

export function mergeChat(history, incoming) {
  const messages = new Map()
  for (const message of [...history, ...incoming]) {
    const id = message._id || message.id
    if (id && message.moderationStatus === 'approved') messages.set(id, message)
  }
  return [...messages.values()].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)).slice(-50)
}
