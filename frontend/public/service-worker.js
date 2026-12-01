self.addEventListener('push', (event) => {
    let payload = {}
    try {
        payload = event.data?.json() || {}
    } catch (error) {
        console.error('Could not parse a push notification:', error)
        payload = { body: 'You have a new notification.' }
    }

    event.waitUntil(self.registration.showNotification(payload.title || 'IsanoChat', {
        body: payload.body || 'You have a new notification.',
        icon: payload.icon || '/favicon.svg',
        badge: '/favicon.svg',
        tag: payload.tag,
        timestamp: payload.timestamp ? new Date(payload.timestamp).getTime() : Date.now(),
        data: payload.data || { url: '/' },
        ...(payload.type === 'call' ? {
            requireInteraction: true,
            actions: [
                { action: 'accept-call', title: 'Accept' },
                { action: 'decline-call', title: 'Decline' },
            ],
        } : {}),
    }))
})

self.addEventListener('notificationclick', (event) => {
    event.notification.close()
    const data = event.notification.data || {}
    const destination = new URL(data.url || '/', self.location.origin)
    if (destination.origin !== self.location.origin) destination.href = self.location.origin

    event.waitUntil((async () => {
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
        const client = windows.find((windowClient) => new URL(windowClient.url).origin === self.location.origin)
        if (client) {
            if (data.type === 'call' && event.action) {
                await client.focus()
                windows.forEach((windowClient) => {
                    if (new URL(windowClient.url).origin === self.location.origin) {
                        windowClient.postMessage({
                            type: 'call-notification-action',
                            callId: data.callId,
                            action: event.action,
                        })
                    }
                })
                return
            }
            if (client.navigate) await client.navigate(destination.href)
            await client.focus()
            return
        }

        await self.clients.openWindow(destination.href)
    })())
})
