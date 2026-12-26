// Dedicated push scope. Page navigation and offline caching belong to the app worker.
self.addEventListener('push', event => {
  const data = event.data?.json()
  if (!data || !/^(demo|[a-f\d]{24})$/i.test(data.matchId)) return
  event.waitUntil(self.registration.showNotification(data.title, {
    body: data.body, tag: data.tag, data: { matchId: data.matchId }
  }))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const id = event.notification.data?.matchId
  if (!/^(demo|[a-f\d]{24})$/i.test(id)) return
  const url = new URL('/matches/' + id, self.location.origin)
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows => {
    const open = windows.find(client => new URL(client.url).origin === url.origin &&
      new URL(client.url).pathname === url.pathname)
    return open ? open.focus() : self.clients.openWindow(url.href)
  }))
})
