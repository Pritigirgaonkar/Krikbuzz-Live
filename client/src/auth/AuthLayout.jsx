import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { Eye, EyeOff } from 'lucide-react'
import { useAuth } from './AuthContext'
import { Logo } from '../components/layout/Navigation'
import '../pages/login.css'

const links = [['Home', '/'], ['Live Scores', '/#live'], ['Predictions', '/my-predictions'], ['Leaderboard', '/leaderboard'], ['Insights', '/insights']]

function Links({ label, signup }) {
  return <nav aria-label={label}>{links.filter(([, to]) => signup || to !== '/leaderboard')
    .map(([name, to]) => <Link key={to} to={to}>{name}</Link>)}</nav>
}

export function AuthField({ id, label, icon: Icon, error, busy, hint, mark, type = 'text', ...props }) {
  const [visible, setVisible] = useState(false)
  const secret = type === 'password'
  const describedBy = [hint && id + '-hint', error && id + '-error'].filter(Boolean).join(' ')
  return <>
    <label htmlFor={id}>{label}{mark && <span aria-hidden="true"> *</span>}</label>
    <div className="auth-field">
      <Icon size={18} />
      <input {...props} id={id} name={id} type={secret && visible ? 'text' : type}
        required readOnly={busy} aria-invalid={!!error} aria-describedby={describedBy || undefined} />
      {secret && <button type="button" aria-label={(visible ? 'Hide ' : 'Show ') + (id === 'confirm' ? 'password confirmation' : 'password')}
        onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button>}
    </div>
    {hint && <p className="auth-hint" id={id + '-hint'}>{hint}</p>}
    {error && <p role="alert" id={id + '-error'}>{error}</p>}
  </>
}

export default function AuthLayout({ signup = false, stadium, children }) {
  const { user } = useAuth()
  const { state } = useLocation()
  const from = state?.from
  const destination = typeof from === 'string' ? from : from?.pathname === '/' ? '/' + (from.hash || '') : ''
  const title = signup ? 'Sign Up' : 'Login'
  useEffect(() => {
    const previous = document.title
    document.title = title + ' | Krikbuzz Live'
    window.scrollTo({ top: 0, behavior: 'instant' })
    return () => { document.title = previous }
  }, [title])
  const safeReturn = /^\/(#(home|live|results|upcoming|leaderboard))?$/.test(destination) ||
    ['/my-predictions', '/profile', '/admin'].includes(destination) ||
    /^\/matches\/(demo|[a-f\d]{24})#(predictions|chat|ask|leaderboard)$/.test(destination)
  if (user) return <Navigate replace to={safeReturn ? destination : '/'} />
  return <div className={signup ? 'auth-page signup' : 'auth-page'}>
    <a className="skip" href="#welcome">Skip to {title.toLowerCase()}</a>
    <header><div className="auth-width">
      <Logo /><Links label="Main" signup={signup} />
      <div className="auth-actions">
        <Link aria-current={!signup ? 'page' : undefined} to="/login">Login</Link>
        <Link aria-current={signup ? 'page' : undefined} to="/signup">Sign Up</Link>
      </div>
    </div></header>
    <main>
      <aside className="auth-stadium"><Logo />{stadium}</aside>
      <section className="auth-panel">
        <div className="auth-mobile"><Logo /><p>Live cricket, closer to the action.</p></div>
        {children}
      </section>
    </main>
    {!signup && <footer><div className="auth-width">
      <div><Logo /><p>Live scores, over-by-over predictions and fan insights — all in one place.</p></div>
      <Links label="Footer" />
      <div className="auth-rights"><span>© 2026 Krikbuzz Live. All rights reserved.</span><span>Built for cricket fans, everywhere.</span></div>
    </div></footer>}
  </div>
}
