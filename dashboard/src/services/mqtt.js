/**
 * @nhom     : cuaLot-system / Dashboard / Services
 * @chucnang : MQTT.js singleton client — kết nối WSS qua nginx /mqtt
 *             - Auto reconnect
 *             - Singleton pattern: chỉ tạo một connection duy nhất
 *             - Export subscribe/publish/disconnect functions
 * @lienquan : dashboard/src/hooks/useMqtt.js
 * @alias    : mqtt, websocket, realtime, singleton, broker
 */

import mqtt from 'mqtt'

const DEFAULT_MQTT_URL = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/mqtt`
const MQTT_URL     = import.meta.env.VITE_MQTT_URL || DEFAULT_MQTT_URL
const MQTT_USER    = 'dashboard_client'
const MQTT_PASS    = import.meta.env.VITE_MQTT_DASH_PASS || ''

// ── Singleton state ───────────────────────────────────────────
let client       = null
let subscribers  = {}   // { topic: [callback, ...] }
let statusCbs    = []   // connection status callbacks

/**
 * Kết nối MQTT broker — gọi một lần khi app khởi động
 * @output mqtt.Client — client instance
 */
export function connectMqtt() {
  if (client) return client
  if (!MQTT_PASS) {
    console.warn('[MQTT] VITE_MQTT_DASH_PASS chưa được cấu hình; dashboard sẽ không kết nối được broker.')
  }

  client = mqtt.connect(MQTT_URL, {
    username:      MQTT_USER,
    password:      MQTT_PASS,
    reconnectPeriod: 3000,  // 3 giây reconnect
    connectTimeout:  10000,
    keepalive:       60,
    clientId:       `dashboard_${Math.random().toString(16).slice(2, 8)}`,
  })

  client.on('connect', () => {
    console.log('[MQTT] Connected to broker')
    _notifyStatus('connected')
    // Re-subscribe tất cả topics sau khi reconnect
    Object.keys(subscribers).forEach((topic) => client.subscribe(topic))
  })

  client.on('reconnect', () => {
    console.log('[MQTT] Reconnecting...')
    _notifyStatus('reconnecting')
  })

  client.on('disconnect', () => {
    console.log('[MQTT] Disconnected')
    _notifyStatus('disconnected')
  })

  client.on('error', (err) => {
    console.error('[MQTT] Error:', err.message)
    _notifyStatus('disconnected')
  })

  client.on('message', (topic, payload) => {
    const msg = payload.toString()

    // Gọi tất cả subscribers match topic (hỗ trợ wildcard +)
    Object.entries(subscribers).forEach(([subTopic, cbs]) => {
      if (_topicMatch(subTopic, topic)) {
        cbs.forEach((cb) => {
          try {
            cb(topic, msg)
          } catch (e) {
            console.error('[MQTT] Subscriber error:', e)
          }
        })
      }
    })
  })

  return client
}

/**
 * Subscribe một topic MQTT
 * @input  topic (str)      — MQTT topic (hỗ trợ wildcard +)
 * @input  callback (fn)    — fn(topic, message) được gọi khi nhận data
 * @output fn               — hàm unsubscribe
 */
export function subscribeTopic(topic, callback) {
  if (!subscribers[topic]) {
    subscribers[topic] = []
    if (client?.connected) client.subscribe(topic)
  }
  subscribers[topic].push(callback)

  // Trả về cleanup function
  return () => {
    subscribers[topic] = subscribers[topic].filter((cb) => cb !== callback)
    if (subscribers[topic].length === 0) {
      delete subscribers[topic]
      if (client?.connected) client.unsubscribe(topic)
    }
  }
}

/**
 * Đăng ký callback theo dõi trạng thái kết nối
 * @input  callback (fn) — fn('connected'|'reconnecting'|'disconnected')
 * @output fn            — cleanup function
 */
export function onStatusChange(callback) {
  statusCbs.push(callback)
  return () => { statusCbs = statusCbs.filter((cb) => cb !== callback) }
}

/**
 * Lấy trạng thái kết nối hiện tại
 */
export function getMqttStatus() {
  if (!client) return 'disconnected'
  if (client.connected)  return 'connected'
  return 'reconnecting'
}

// ── Private helpers ───────────────────────────────────────────

function _notifyStatus(status) {
  statusCbs.forEach((cb) => cb(status))
}

/**
 * Kiểm tra topic có match với subscription topic không (hỗ trợ wildcard +)
 */
function _topicMatch(subTopic, msgTopic) {
  const subParts = subTopic.split('/')
  const msgParts = msgTopic.split('/')
  if (subParts.length !== msgParts.length) return false
  return subParts.every((p, i) => p === '+' || p === msgParts[i])
}
