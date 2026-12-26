import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Menu, X, ArrowUpRight, CalendarDays, ShieldCheck } from 'lucide-react'
import { initials } from '../../utils/match'
import { Button } from '../common/UI'
import { useAuth } from '../../auth/AuthContext'

const links = [['Home', 'home'], ['Live Matches', 'live'], ['Upcoming', 'upcoming']]
const leagueLinks = [['Leaderboard', '/leaderboard'], ['My Predictions', '/my-predictions']]

export function Logo() {
  return <Link to="/#home" className="logo" aria-label="Krikbuzz Live home">
    <img src="/images/mark.svg" alt="" width="45" height="36" />
    <span>KRiKBUZZ <em>LIVE</em></span>
  </Link>
}

export function Navbar() {
  const { user, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const toggle = useRef(null)
  const location = useLocation()
  const active = location.hash.slice(1) || 'home'
  useEffect(() => {
    const id = location.hash.slice(1)
    const target = id && document.getElementById(id)
    if (target) target.scrollIntoView()
    else window.scrollTo(0, 0)
  }, [location])
  const close = () => setOpen(false)
  return <header onKeyDown={e => {
    if (e.key === 'Escape' && open) { close(); toggle.current.focus() }
  }}>
    <div className="wrap bar flex items-center justify-between">
      <div onClick={close}><Logo /></div>
      <nav aria-label="Main" id="menu" className={open ? 'tabs expanded' : 'tabs'}>
        <Link onClick={close} to="/#home" aria-current={location.pathname === '/' && active === 'home' ? 'location' : undefined}>Home</Link>
        <Link onClick={close} to="/matches" aria-current={location.pathname === '/matches' ? 'page' : location.pathname.startsWith('/matches/') ? 'location' : undefined}>
          <CalendarDays size={16} /> Matches
        </Link>
        {links.slice(1).map(([name, id]) => <Link key={id} onClick={close} to={'/#' + id}
          aria-current={location.pathname === '/' && active === id ? 'location' : undefined}>{name}</Link>)}
        {leagueLinks.map(([name, path]) => <Link key={path} onClick={close} to={path}
          aria-current={location.pathname === path ? 'page' : undefined}>{name}</Link>)}
        {!user ? <Link className="mobile-login" onClick={close} to="/login">Login</Link> : <>
          <Link className="mobile-login" to="/profile" onClick={close}>My Profile</Link>
          {user.role === 'admin' && <Link className="mobile-login" to="/admin" onClick={close}>Admin Dashboard</Link>}
        </>}
      </nav>
      <div className="actions flex items-center gap-5">
        {user ? <>
          {user.role === 'admin' && <Link className="admin-link" to="/admin" onClick={close} aria-label="Admin Dashboard" title="Admin Dashboard"><ShieldCheck size={21} /></Link>}
          <Link className="avatar" to="/profile" onClick={close} aria-label="My Profile" title="My Profile">{initials(user.name)}</Link>
          <Button onClick={() => { close(); signOut() }}>Sign Out</Button>
        </> : <>
          <Link className="login" onClick={close} to="/login">Login</Link>
          <Button to="/signup" onClick={close}>Sign Up <ArrowUpRight size={16} /></Button>
        </>}
        <button ref={toggle} type="button" className="toggle" aria-expanded={open} aria-controls="menu"
          aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
      </div>
    </div>
  </header>
}

export function Footer() {
  const { user, signOut } = useAuth()
  return <footer><div className="wrap">
    <div className="footer-grid">
      <div><Logo /><p>Live scores, predictions and every moment in between. Your home for cricket.</p></div>
      <nav aria-label="Explore"><h3>Explore</h3>
        {links.slice(0, 3).map(([name, id]) => <Link key={id} to={'/#' + id}>{id === 'upcoming' ? 'Upcoming Matches' : name}</Link>)}
        <Link to="/#results">Completed Matches</Link>
        {leagueLinks.map(([name, path]) => <Link key={path} to={path}>{name}</Link>)}
      </nav>
      <nav aria-label="Account"><h3>Account</h3>{user ? <>
        <Link to="/profile">My Profile</Link>
        {user.role === 'admin' && <Link to="/admin">Admin Dashboard</Link>}
        <button onClick={signOut}>Sign Out</button>
      </> :
        <><Link to="/login">Login</Link><Link to="/signup">Sign Up</Link></>}</nav>
    </div>
    <div className="copyright flex flex-wrap justify-between gap-2"><span>© {new Date().getFullYear()} Krikbuzz Live</span><span>Built for cricket fans.</span></div>
  </div></footer>
}
