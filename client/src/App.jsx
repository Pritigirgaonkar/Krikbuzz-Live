import { useConnection } from './hooks/useRealtime'
import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { Navbar, Footer } from './components/layout/Navigation'
import { Button } from './components/common/UI'
import Home from './pages/Home'
import Matches from './pages/Matches'
import MatchDetails from './pages/MatchDetails'
import Leaderboard from './pages/Leaderboard'
import MyPredictions from './pages/MyPredictions'
import Login from './pages/Login'
import Signup from './pages/Signup'
import { AuthProvider, useAuth } from './auth/AuthContext'

const Profile = lazy(() => import('./pages/Profile'))
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'))

function AccountRoute({ admin = false }) {
  const { user } = useAuth()
  if (!user) return <Navigate replace to="/login" state={{ from: admin ? '/admin' : '/profile' }} />
  if (admin && user.role !== 'admin') return <main className="wrap league-page">
    <h1>Access denied</h1><p>Administrator access is required.</p>
    <Button to="/profile">Back to profile</Button>
  </main>
  return <Suspense fallback={<main className="wrap league-page" role="status">Loading…</main>}>
    {admin ? <AdminDashboard key={user.id} /> : <Profile key={user.id} />}
  </Suspense>
}

function ComingSoon() {
  const name = useLocation().pathname.split('/')[1]
  const label = { insights: 'Insights' }[name]
  return <main className="wrap soon"><p className="eyebrow">{label || 'Krikbuzz Live'}</p>
    <h1>{label ? 'Coming soon' : 'Page unavailable'}</h1>
    <Button to="/#home"><ArrowLeft size={17} /> Back to Home</Button></main>
}

function Connection() {
  const state = useConnection()
  return state && <div className="wrap flex justify-end text-xs py-1 text-emerald-200" role="status">Socket &middot; {state}</div>
}

function Site() {
  return <>
    <a className="skip" href="#main">Skip navigation</a>
    <Navbar />
    <Connection />
    <div id="main"><Routes>
      <Route path="/" element={<Home />} />
      <Route path="/matches" element={<Matches />} />
      <Route path="/matches/:id" element={<MatchDetails />} />
      <Route path="/leaderboard" element={<Leaderboard />} />
      <Route path="/my-predictions" element={<MyPredictions />} />
      <Route path="/profile" element={<AccountRoute />} />
      <Route path="/admin" element={<AccountRoute admin />} />
      <Route path="/predictions" element={<Navigate replace to="/my-predictions" />} />
      <Route path="*" element={<ComingSoon />} />
    </Routes></div>
    <Footer />
  </>
}

export default function App() {
  return <BrowserRouter><AuthProvider><Routes>
    <Route path="/login" element={<Login />} />
    <Route path="/signup" element={<Signup />} />
    <Route path="*" element={<Site />} />
  </Routes></AuthProvider></BrowserRouter>
}
