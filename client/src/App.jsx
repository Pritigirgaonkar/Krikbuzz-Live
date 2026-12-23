import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { Navbar, Footer } from './components/layout/Navigation'
import { Button } from './components/common/UI'
import Home from './pages/Home'
import Login from './pages/Login'
import Signup from './pages/Signup'
import { AuthProvider } from './auth/AuthContext'

function ComingSoon() {
  const name = useLocation().pathname.split('/')[1]
  const label = { matches: 'Match details', insights: 'Insights', leaderboard: 'Leaderboard', predictions: 'Predictions' }[name]
  return <main className="wrap soon"><p className="eyebrow">{label || 'Krikbuzz Live'}</p>
    <h1>{label ? 'Coming soon' : 'Page unavailable'}</h1>
    <Button to="/#home"><ArrowLeft size={17} /> Back to Home</Button></main>
}

function Site() {
  return <>
    <a className="skip" href="#main">Skip navigation</a>
    <Navbar />
    <div id="main"><Routes><Route path="/" element={<Home />} /><Route path="*" element={<ComingSoon />} /></Routes></div>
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
