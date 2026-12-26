import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

function offlineShell() {
  return {
    name: 'krikbuzz-offline-shell',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter(name =>
        name === 'index.html' || /^assets\/(index-.*\.(js|css)|.*\.woff2)$/.test(name))
      if (!files.includes('index.html') || !files.some(file => file.endsWith('.js')))
        this.error('Missing offline entry files')
      const template = readFileSync(new URL('./offline-worker.js', import.meta.url), 'utf8')
      const version = createHash('sha256').update(template).update(bundle['index.html'].source).digest('hex').slice(0, 16)
      const config = { version, files: files.map(file => '/' + file) }
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: template.replace('self.__SHELL__', JSON.stringify(config)) })
    }
  }
}

export default defineConfig(({ command, mode }) => {
  if (command === 'build' && mode === 'production') {
    const base = loadEnv(mode, process.cwd(), 'VITE_').VITE_API_BASE_URL
    if (base && !/^https:\/\/[^/?#@\s]+(?:\/[^?#\s]*)?$/i.test(base) && !/^\/(?!\/)[^?#\s]*$/.test(base)) {
      throw new Error('Use an HTTPS API base or a same-origin path for production')
    }
  }
  return { plugins: [react(), tailwindcss(), offlineShell()] }
})
