// Each scope owns one registration. A failed attempt can be retried.
const registrations = new Map()
export function registerWorker(scope) {
  if (!registrations.has(scope)) {
    const pending = navigator.serviceWorker.register(scope + 'sw.js', { scope })
      .catch(error => { registrations.delete(scope); throw error })
    registrations.set(scope, pending)
  }
  return registrations.get(scope)
}
