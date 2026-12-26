// Vite supplies the hashed entry assets. Never use a general HTTP response cache.
const { version, files } = self.__SHELL__
const prefix = 'krikbuzz-shell-'
const name = prefix + version
const shell = new Set([...files, '/images/mark.svg', '/images/stadium.webp', '/manifest.webmanifest',
  '/krikbuzz-180.png', '/krikbuzz-192.png', '/krikbuzz-512.png'])

self.addEventListener('install', event => {
  event.waitUntil(caches.open(name).then(cache => cache.addAll([...shell].map(path =>
    new Request(path, { credentials: 'omit', cache: 'reload' })))))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== name).map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || request.headers.has('authorization') ||
      url.origin !== self.location.origin || url.pathname.startsWith('/wicket-alerts/')) return
  if (request.mode === 'navigate' && /^\/(?:matches(?:\/[^/]+)?\/?)?$/.test(url.pathname)) {
    event.respondWith(fetch(request).catch(() => caches.match('/index.html', { cacheName: name })))
    return
  }
  if (url.search || !shell.has(url.pathname)) return
  // Crossorigin module loads can have different Origin headers than install-time
  // fetches. Only these exact, same-origin public assets are invariant.
  event.respondWith(caches.match(url.pathname, { cacheName: name, ignoreVary: true })
    .then(hit => hit || fetch(request)))
})
