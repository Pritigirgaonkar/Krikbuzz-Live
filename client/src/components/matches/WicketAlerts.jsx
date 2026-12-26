import { useEffect, useRef, useState } from 'react'
import { Bell, BellOff } from 'lucide-react'
import { api } from '../../services/api'
import { registerWorker } from '../../services/workers'

const publicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY
const denied = 'Notifications are blocked. Allow them in browser settings to enable alerts.'
const supported = () => window.isSecureContext && navigator.serviceWorker && window.PushManager && window.Notification

export default function WicketAlerts({ match, user }) {
  const path = '/matches/' + encodeURIComponent(match.id) + '/wicket-alerts'
  const [enabled, setEnabled] = useState(false)
  const [busy, setBusy] = useState(true)
  const [message, setMessage] = useState('')
  const registration = useRef(null)
  const completed = !match.isDemo && match.status === 'completed'

  useEffect(() => {
    if (!publicKey || !user || !supported()) return
    const controller = new AbortController()
    const { signal } = controller
    async function check() {
      try {
        const worker = await registerWorker('/wicket-alerts/')
        if (signal.aborted) return
        registration.current = worker
        const subscription = await worker.pushManager.getSubscription()
        if (subscription) {
          const { data } = await api.post(path + '/status', { endpoint: subscription.endpoint },
            { protected: true, signal })
          if (!signal.aborted) setEnabled(data.enabled)
        }
      } catch {
        if (!signal.aborted) setMessage('Could not check alerts. Please try again.')
      } finally {
        if (!signal.aborted) setBusy(false)
      }
    }
    check()
    return () => controller.abort()
  }, [path, user])

  async function toggle() {
    setBusy(true)
    setMessage('')
    try {
      if (!enabled && Notification.permission !== 'granted') {
        const permission = await Notification.requestPermission()
        if (permission !== 'granted') {
          setMessage(permission === 'denied' ? denied : 'Permission was not granted. Alerts remain off.')
          return
        }
      }
      const worker = registration.current ?? await registerWorker('/wicket-alerts/')
      const push = worker.pushManager
      const current = await push.getSubscription()
      if (enabled) {
        // A browser subscription can still serve other matches.
        if (current) await api.delete(path, { protected: true, data: { endpoint: current.endpoint } })
      } else {
        const key = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
        const subscription = current ?? await push.subscribe({ userVisibleOnly: true, applicationServerKey: key })
        await api.put(path, subscription.toJSON(), { protected: true })
      }
      setEnabled(!enabled)
      setMessage(enabled ? 'Wicket alerts disabled.' : 'Wicket alerts enabled on this device.')
    } catch {
      setMessage(Notification.permission === 'denied' ? denied : 'Could not update alerts. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  if (!publicKey || (completed && !enabled && !message)) return null
  if (!supported()) return <small>Wicket alerts are unsupported in this browser.</small>
  if (!user) return <small>Sign in to enable wicket alerts.</small>
  const blocked = !enabled && Notification.permission === 'denied'
  return <div>
    <button type="button" className="text-link" disabled={busy || blocked || (completed && !enabled)}
      aria-pressed={enabled} onClick={toggle}>
      {enabled ? <BellOff size={16} /> : <Bell size={16} />}
      {enabled ? 'Disable Wicket Alerts' : 'Enable Wicket Alerts'}
    </button>
    <div role="status"><small>{blocked ? denied : message}</small></div>
  </div>
}
