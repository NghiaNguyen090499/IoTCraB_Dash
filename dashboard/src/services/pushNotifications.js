/**
 * @nhom     : cuaLot-system / Dashboard / Services
 * @chucnang : Web Push Notifications — service worker, subscribe/unsubscribe,
 *             lưu subscription lên Sensor Service
 * @lienquan : dashboard/public/sw.js, services/sensor/main.py
 * @alias    : webpush, notification, service-worker, vapid
 */

import api from './api'

export function supportsPushNotifications() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

export function getNotificationPermission() {
  if (typeof Notification === 'undefined') return 'unsupported'
  return Notification.permission
}

export async function getPushSubscriptionState() {
  if (!supportsPushNotifications()) {
    return {
      supported: false,
      permission: 'unsupported',
      subscribed: false,
      subscription: null,
    }
  }

  const registration = await navigator.serviceWorker.getRegistration('/')
  const subscription = registration ? await registration.pushManager.getSubscription() : null

  return {
    supported: true,
    permission: Notification.permission,
    subscribed: Boolean(subscription),
    subscription,
  }
}

export async function subscribeToPushNotifications() {
  if (!supportsPushNotifications()) {
    throw new Error('Trình duyệt hoặc thiết bị này chưa hỗ trợ Web Push.')
  }

  let permission = Notification.permission
  if (permission === 'default') {
    permission = await Notification.requestPermission()
  }
  if (permission !== 'granted') {
    throw new Error('Bạn chưa cấp quyền nhận notification cho trình duyệt.')
  }

  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  await navigator.serviceWorker.ready

  let subscription = await registration.pushManager.getSubscription()
  if (!subscription) {
    const publicKey = await fetchVapidPublicKey()
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    })
  }

  await savePushSubscription(subscription)
  return subscription
}

export async function unsubscribeFromPushNotifications() {
  if (!supportsPushNotifications()) return false

  const registration = await navigator.serviceWorker.getRegistration('/')
  const subscription = registration ? await registration.pushManager.getSubscription() : null
  if (!subscription) return false

  await api.delete('/notifications/subscriptions', {
    data: { endpoint: subscription.endpoint },
  })
  await subscription.unsubscribe()
  return true
}

export async function sendTestPushNotification() {
  const response = await api.post('/notifications/test', {
    title: 'cuaLot IoT',
    body: 'Thông báo thử nghiệm từ Dashboard',
  })
  return response.data
}

export async function listPushNotificationDevices({ includeAll = false } = {}) {
  const response = await api.get('/notifications/subscriptions', {
    params: includeAll ? { all: true } : undefined,
  })
  return response.data.subscriptions || []
}

async function fetchVapidPublicKey() {
  const response = await api.get('/notifications/vapid-public-key')
  const publicKey = response.data?.public_key
  if (!publicKey || typeof publicKey !== 'string') {
    throw new Error('Backend chưa trả VAPID public key hợp lệ.')
  }
  return publicKey
}

async function savePushSubscription(subscription) {
  await api.post('/notifications/subscriptions', subscription.toJSON())
}

function urlBase64ToUint8Array(base64Url) {
  if (!base64Url || typeof base64Url !== 'string') {
    throw new Error('VAPID public key không hợp lệ.')
  }

  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4)
  const base64 = `${base64Url}${padding}`.replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)

  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i)
  }

  return outputArray
}
