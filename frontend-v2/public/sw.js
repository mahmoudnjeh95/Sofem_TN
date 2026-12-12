// SOFEM service worker: lets the app be installed from the browser and open without a network.
// It never stores API answers (business data stays on the server, nothing is left on the phone):
// only the app's own files are kept, and pages always try the network first, so a deploy
// shows up at the next launch.
// The build (vite.config.ts, precacheList) fills in VERSION and PRECACHE: every file of the app,
// saved at install so every screen opens fast, and offline, even before it was first visited.
const VERSION = 'dev'
const PRECACHE = []
const CACHE = `sofem-app-${VERSION}`
const SHELL = '/app/'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.allSettled([
        c.add(new Request(SHELL, { cache: 'reload' })),
        // One by one: a file that fails to download is fetched later, it does not stop the install.
        ...PRECACHE.map((f) => c.add(f)),
      ]))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('sofem-app-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/app/')) return

  // Pages: network first; offline → the cached app shell (it shows its own "no connection" errors).
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(SHELL, copy)) }
          return res
        })
        .catch(() => caches.match(SHELL).then((r) => r || Response.error())),
    )
    return
  }

  // Built files have content-hashed names and never change: cache first.
  if (url.pathname.startsWith('/app/assets/') || url.pathname.startsWith('/app/icons/')) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)) }
        return res
      })),
    )
  }
})
