import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'
import { registerWorker } from './services/workers'

createRoot(document.getElementById('root')).render(<App />)

if (import.meta.env.PROD && window.isSecureContext && navigator.serviceWorker) {
  registerWorker('/').catch(() => console.warn('Offline shell unavailable'))
}
