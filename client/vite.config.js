import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ command, mode }) => {
  if (command === 'build' && mode === 'production') {
    const base = loadEnv(mode, process.cwd(), 'VITE_').VITE_API_BASE_URL
    if (base && !/^https:\/\/[^/?#@\s]+(?:\/[^?#\s]*)?$/i.test(base) && !/^\/(?!\/)[^?#\s]*$/.test(base)) {
      throw new Error('Use an HTTPS API base or a same-origin path for production')
    }
  }
  return { plugins: [react(), tailwindcss()] }
})
