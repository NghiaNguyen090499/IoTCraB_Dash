self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('push', (event) => {
  let payload = {}

  try {
    payload = event.data ? event.data.json() : {}
  } catch {
    payload = {
      title: 'cuaLot IoT',
      body: event.data ? event.data.text() : 'Co canh bao moi',
    }
  }

  const title = payload.title || 'cuaLot IoT'
  const options = {
    body: payload.body || payload.message || 'Co canh bao moi tu he thong',
    icon: payload.icon || '/icons/icon.svg',
    badge: payload.badge || '/icons/icon.svg',
    tag: payload.tag || 'cualot-alert',
    renotify: true,
    requireInteraction: payload.requireInteraction ?? true,
    data: {
      url: payload.url || '/alerts',
      ...(payload.data || {}),
    },
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()

  const targetUrl = new URL(event.notification.data?.url || '/alerts', self.location.origin).href

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      const existingClient = clientList.find((client) =>
        client.url.startsWith(self.location.origin)
      )

      if (existingClient) {
        existingClient.focus()
        if ('navigate' in existingClient) {
          return existingClient.navigate(targetUrl)
        }
        return undefined
      }

      return self.clients.openWindow(targetUrl)
    })
  )
})
