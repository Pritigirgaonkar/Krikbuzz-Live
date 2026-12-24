import { createContext, useContext, useLayoutEffect, useState } from 'react'
import { hub } from '../services/live'
import { api } from '../services/api'

const Auth = createContext(null)
const key = 'krikbuzz.session'

// Claims control the local session lifetime only. Express verifies the signature
// and checks the current database role for every protected operation.
function sessionFrom({ token, user }) {
  const parts = token.split('.')
  const { id, role, exp } = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')))
  if (parts.length !== 3 || !parts[2] || !id || id !== user.id || role !== user.role ||
      !['fan', 'admin'].includes(role) || !Number.isSafeInteger(exp) || exp * 1000 <= Date.now() ||
      typeof user.email !== 'string' || typeof user.name !== 'string') throw Error('Invalid session')
  return { token, user: { id, role, email: user.email, name: user.name }, expires: exp * 1000 }
}

function persist(session) {
  try {
    if (session) sessionStorage.setItem(key, JSON.stringify(session))
    else sessionStorage.removeItem(key)
  } catch { /* Storage may be blocked. Keep the session in memory. */ }
}

function restore() {
  try {
    const stored = sessionStorage.getItem(key)
    return stored ? sessionFrom(JSON.parse(stored)) : null
  } catch {
    persist(null)
    return null
  }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(restore)
  function signOut() {
    persist(null)
    setSession(null)
  }
  // Install the interceptor before protected pages fetch on a direct reload.
  useLayoutEffect(() => {
    hub.authenticate(session?.token)
    if (!session) return
    const timer = setTimeout(signOut, session.expires - Date.now())
    // Send credentials only on explicit protected requests to this API.
    const request = api.interceptors.request.use(config => {
      if (config.protected && config.baseURL === api.defaults.baseURL && /^\/(?![/\\])/.test(config.url)) {
        config.headers.Authorization = 'Bearer ' + session.token
      }
      return config
    })
    let active = true
    const response = api.interceptors.response.use(undefined, error => {
      if (active && error.config?.protected && error.response?.status === 401) signOut()
      return Promise.reject(error)
    })
    return () => {
      active = false
      clearTimeout(timer)
      api.interceptors.request.eject(request)
      api.interceptors.response.eject(response)
    }
  }, [session])

  async function authenticate(action, fields, signal) {
    const { data } = await api.post('/auth/' + action, fields, { signal })
    if (signal.aborted) return
    const next = sessionFrom(data)
    if (action === 'signup' && next.user.role !== 'fan') throw Error('Unexpected registration response')
    persist(next)
    setSession(next)
  }
  const signIn = (email, password, signal) => authenticate('login', { email, password }, signal)
  const signUp = (name, email, password, signal) => authenticate('signup', { name, email, password }, signal)
  return <Auth.Provider value={{ user: session?.user, signIn, signUp, signOut }}>{children}</Auth.Provider>
}

export const useAuth = () => useContext(Auth)
