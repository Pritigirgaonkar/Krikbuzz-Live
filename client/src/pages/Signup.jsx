import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, LoaderCircle, Lock, Mail, Radio, Sparkles, Target, Trophy, User, UserPlus } from 'lucide-react'
import { useAuth } from '../auth/AuthContext'
import AuthLayout, { AuthField } from '../auth/AuthLayout'
import './signup.css'

const features = [
  [Radio, 'Real-Time Cricket Scores', 'Ball-by-ball updates from every match, the moment they happen.'],
  [Target, 'Predict & Earn Points', 'Predict the next over and turn cricket sense into points.'],
  [Trophy, 'Compete on the Leaderboard', 'Climb the rankings against fans around the world.'],
  [Sparkles, 'AI-Powered Cricket Insights', 'Explore data-backed insights on form, matchups and momentum.']
]

function Stadium() {
  return <>
    <div className="signup-pitch">
      <p className="auth-kicker">Your cricket journey starts here</p>
      <h2>Join the Cricket<br /><em>Revolution.</em></h2>
      <p>Experience every delivery, predict the next over, and compete with passionate cricket fans.</p>
      <ul>{features.map(([Icon, title, detail]) => <li key={title}>
        <span><Icon size={18} /></span><div><strong>{title}</strong><p>{detail}</p></div>
      </li>)}</ul>
    </div>
    <p className="signup-fans">Live cricket, built for the fans.</p>
  </>
}

function validate(name, email, password, fields) {
  const issues = {}
  if (!name) issues.name = 'Enter your full name.'
  else if (name.length > 100 || !/\p{L}/u.test(name)) issues.name = 'Use a name with letters and up to 100 characters.'
  if (!email) issues.email = 'Enter your email address.'
  else if (email.length > 254 || fields.email.validity.typeMismatch || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    issues.email = 'Enter a valid email address.'
  }
  if (!password) issues.password = 'Enter a password.'
  else if ([...password].length < 8 || !/\p{L}/u.test(password) || !/\p{Nd}/u.test(password)) {
    issues.password = 'Include both letters and numbers in at least 8 characters.'
  } else if (new TextEncoder().encode(password).length > 72) {
    issues.password = 'Shorten your password to 72 bytes or fewer.'
  }
  if (!fields.confirm.value) issues.confirm = 'Confirm your password.'
  else if (fields.confirm.value !== password) issues.confirm = 'Passwords do not match.'
  return issues
}

function failure(error) {
  // Express rejects this request before the signup controller can create a user.
  if (error.response?.status === 503 && error.response.data?.status === 'degraded' &&
      error.response.data.message === 'Database temporarily unavailable.') {
    return { form: 'The database is temporarily unavailable. This attempt did not create an account. Please try again later.' }
  }
  if (error.response?.status === 400 && error.response.data?.message === 'Email already registered') {
    return { email: 'Email already registered. Sign in or use another address.' }
  }
  if (error.code === 'ERR_NETWORK') return { form: 'Unable to connect. Check your connection and try again.' }
  if (['ECONNABORTED', 'ETIMEDOUT'].includes(error.code)) return { form: 'Registration timed out. Try signing in before retrying.' }
  if (error.response?.status === 429) return { form: 'Too many attempts. Please try again in a minute.' }
  if (error.response?.status === 400) return { form: 'Check your name, email and password and try again.' }
  return { form: 'Registration is temporarily unavailable. Please try again.' }
}

function SignupForm() {
  const { signUp } = useAuth()
  const pending = useRef(null)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  useEffect(() => () => pending.current?.abort(), [])

  async function submit(event) {
    event.preventDefault()
    if (pending.current) return
    const fields = event.currentTarget.elements
    const name = fields.namedItem('name').value.trim()
    const email = fields.email.value.trim()
    const password = fields.password.value
    const issues = validate(name, email, password, fields)
    setErrors(issues)
    const first = Object.keys(issues)[0]
    if (first) return fields.namedItem(first).focus()

    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    try {
      await signUp(name, email, password, controller.signal)
    } catch (error) {
      if (!controller.signal.aborted) {
        const next = failure(error)
        setErrors(next)
        if (next.email) fields.email.focus()
      }
    } finally {
      pending.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return <div className="signup-box">
    <form method="post" onSubmit={submit} noValidate aria-labelledby="welcome">
      <span className="auth-icon"><UserPlus size={19} /></span>
      <h1 id="welcome" tabIndex={-1}>Create Your Account</h1>
      <p>Join Krikbuzz Live and never miss a moment.</p>
      <AuthField mark id="name" label="Full Name" icon={User} autoComplete="name"
        placeholder="e.g. Ananya Sharma" busy={busy} error={errors.name} />
      <AuthField mark id="email" label="Email Address" icon={Mail} type="email" autoComplete="email"
        placeholder="you@example.com" busy={busy} error={errors.email} />
      <AuthField mark id="password" label="Password" icon={Lock} type="password" autoComplete="new-password"
        placeholder="Create a strong password" busy={busy} error={errors.password}
        hint="Use at least 8 characters with a mix of letters and numbers." />
      <AuthField mark id="confirm" label="Confirm Password" icon={Lock} type="password" autoComplete="new-password"
        placeholder="Re-enter your password" busy={busy} error={errors.confirm} />
      {errors.form && <p role="alert">{errors.form}</p>}
      <button type="submit" disabled={busy} aria-live="polite">
        {busy ? <>Creating account… <LoaderCircle size={17} className="motion-safe:animate-spin" /></> :
          <>Create Account <ArrowRight size={16} /></>}
      </button>
    </form>
    <p className="signup-login">Already have an account? <Link to="/login">Sign In</Link></p>
    <Link className="auth-back" to="/"><ArrowLeft size={15} /> Back to Home</Link>
  </div>
}

export default function Signup() {
  return <AuthLayout signup stadium={<Stadium />}><SignupForm /></AuthLayout>
}
