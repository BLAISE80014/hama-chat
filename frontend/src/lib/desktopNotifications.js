import { axiosInstance } from './axios'

const notifiedMessageIds = new Set()
const fallbackNotifications = new Map()

export const claimMessageNotification = (messageId) => {
    const now = Date.now()
    try {
        const previous = JSON.parse(localStorage.getItem('isano:last-notified-message') || 'null')
        if (previous?.id === String(messageId) && now - previous.time < 60_000) return false
        localStorage.setItem('isano:last-notified-message', JSON.stringify({
            id: String(messageId),
            time: now,
        }))
    } catch (error) {
        console.warn('Could not coordinate message notifications between tabs:', error)
    }
    return true
}

const urlBase64ToUint8Array = (value) => {
    const padding = '='.repeat((4 - (value.length % 4)) % 4)
    const base64 = `${value}${padding}`.replace(/-/g, '+').replace(/_/g, '/')
    const raw = window.atob(base64)
    return Uint8Array.from(raw, (character) => character.charCodeAt(0))
}

export const registerNotificationServiceWorker = async () => {
    if (!('serviceWorker' in navigator)) return null
    return navigator.serviceWorker.register('/service-worker.js')
}

export const enableWebPush = async () => {
    const registration = await registerNotificationServiceWorker()
    if (!registration || !('PushManager' in window)) return false

    const { data } = await axiosInstance.get('/notifications/vapid-public-key')
    if (!data.available || !data.publicKey) return false

    const existing = await registration.pushManager.getSubscription()
    const subscription = existing || await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(data.publicKey),
    })
    await axiosInstance.post('/notifications/subscriptions', {
        subscription: subscription.toJSON(),
    })
    return true
}

export const disableWebPush = async () => {
    const registration = await navigator.serviceWorker?.getRegistration()
    const subscription = await registration?.pushManager.getSubscription()
    if (!subscription) return

    await axiosInstance.delete('/notifications/subscriptions', {
        data: { endpoint: subscription.endpoint },
    })
    await subscription.unsubscribe()
}

export const showDesktopNotification = async ({
    title,
    body,
    icon = '/favicon.svg',
    tag,
    timestamp,
    data = {},
    actions,
}) => {
    if (!('Notification' in window) || Notification.permission !== 'granted') return

    const options = {
        body,
        icon,
        badge: '/favicon.svg',
        tag,
        timestamp: timestamp ? new Date(timestamp).getTime() : Date.now(),
        data: { ...data, url: data.url || '/' },
        ...(actions ? { actions } : {}),
    }

    const registration = await navigator.serviceWorker?.getRegistration()
    if (registration?.active) {
        await registration.showNotification(title, options)
        return
    }

    const notification = new Notification(title, options)
    if (tag) fallbackNotifications.set(tag, notification)
    notification.onclose = () => {
        if (tag) fallbackNotifications.delete(tag)
    }
    notification.onclick = () => {
        window.focus()
        window.location.assign(options.data.url)
        notification.close()
    }
}

export const dismissDesktopNotification = async (tag) => {
    fallbackNotifications.get(tag)?.close()
    fallbackNotifications.delete(tag)
    const registration = await navigator.serviceWorker?.getRegistration()
    const notifications = await registration?.getNotifications({ tag })
    notifications?.forEach((notification) => notification.close())
}

export const notifyIncomingMessage = async (message) => {
    if (!message?._id || notifiedMessageIds.has(String(message._id))) return
    notifiedMessageIds.add(String(message._id))
    if (notifiedMessageIds.size > 200) {
        notifiedMessageIds.delete(notifiedMessageIds.values().next().value)
    }

    await showDesktopNotification({
        title: message.senderName || 'New message',
        body: message.text || message.mediaName || 'Sent you a message',
        icon: message.senderProfilepic || '/avatar.jpg',
        tag: `message-${message._id}`,
        timestamp: message.createdAt,
        data: {
            conversationId: String(message.Sender),
            url: `/?conversation=${encodeURIComponent(String(message.Sender))}`,
        },
    })
}
