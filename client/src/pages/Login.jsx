import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, LoaderCircle, Lock, LogIn, Mail, Radio, Sparkles, Trophy } from 'lucide-react'
import { useAuth } from '../auth/AuthContext'
import AuthLayout, { AuthField } from '../auth/AuthLayout'

const features = [[Radio, 'Real-Time Live Scores'], [Trophy, 'Predict & Earn Points'], [Sparkles, 'AI-Powered Cricket Insights']]

function Stadium() {
  return <>
    <p className="auth-kicker">Live cricket, every ball</p>
    <h2>Stay Ahead<br />of the Game.</h2>
    <p>Every ball matters. Follow live matches, predict the next over, and compete with cricket fans.</p>
    <ul>{features.map(([Icon, label]) => <li key={label}><span><Icon size={18} /></span>{label}</li>)}</ul>
  </>
}

function failure(error) {
  if (['ECONNABORTED', 'ETIMEDOUT'].includes(error.code)) return 'Sign-in timed out. Please try again.'
  if (error.code === 'ERR_NETWORK') return 'Unable to connect. Check your connection and try again.'
  switch (error.response?.status) {
    case 400: return 'Email and password are required.'
    case 401: return 'Invalid email or password.'
    case 429: return 'Too many sign-in attempts. Please try again in a minute.'
    default: return 'Sign-in is temporarily unavailable. Please try again.'
  }
}

function LoginForm() {
  const { signIn } = useAuth()
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const pending = useRef(null)
  useEffect(() => () => pending.current?.abort(), [])

  async function submit(event) {
    event.preventDefault()
    if (pending.current) return
    const fields = event.currentTarget.elements
    const email = fields.email.value.trim()
    const password = fields.password.value
    const issues = {}
    if (!email) issues.email = 'Enter your email address.'
    else if (fields.email.validity.typeMismatch || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      issues.email = 'Enter a valid email address.'
    }
    if (!password) issues.password = 'Enter your password.'
    setErrors(issues)
    if (issues.email || issues.password) {
      fields[issues.email ? 'email' : 'password'].focus()
      return
    }
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    try {
      await signIn(email, password, controller.signal)
    } catch (error) {
      if (!controller.signal.aborted) setErrors({ form: failure(error) })
    } finally {
      pending.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return <form method="post" noValidate onSubmit={submit} aria-labelledby="welcome">
    <span className="auth-icon"><LogIn size={22} /></span>
    <h1 id="welcome" tabIndex={-1}>Welcome Back!</h1>
    <p>Sign in to continue your cricket journey.</p>
    <AuthField id="email" label="Email address" icon={Mail} type="email" autoComplete="email"
      placeholder="you@example.com" maxLength={254} busy={busy} error={errors.email} />
    <AuthField id="password" label="Password" icon={Lock} type="password" autoComplete="current-password"
      placeholder="Enter your password" busy={busy} error={errors.password} />
    {errors.form && <p role="alert">{errors.form}</p>}
    <button type="submit" disabled={busy} aria-live="polite">
      {busy ? <>Signing in… <LoaderCircle className="motion-safe:animate-spin" size={18} /></> : <>Sign In <ArrowRight size={17} /></>}
    </button>
    <p className="auth-create">New to Krikbuzz Live? <Link to="/signup">Create an Account</Link></p>
    <Link className="auth-back" to="/"><ArrowLeft size={16} /> Back to Home</Link>
  </form>
}

export default function Login() {
  return <AuthLayout stadium={<Stadium />}><LoginForm /></AuthLayout>
}
