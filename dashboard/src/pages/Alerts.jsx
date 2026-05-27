/**
 * @nhom     : cuaLot-system / Dashboard / Pages
 * @chucnang : Trang Alerts — log cảnh báo realtime từ MQTT
 * @lienquan : dashboard/src/store/alertStore.js, dashboard/src/hooks/useMqtt.js
 * @alias    : alerts, warning, log, notification
 */

import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Bell,
  BellOff,
  RefreshCw,
  Send,
  Smartphone,
  Trash2,
} from 'lucide-react'
import { format } from 'date-fns'
import { useAlertStore } from '../store/alertStore'
import {
  getPushSubscriptionState,
  listPushNotificationDevices,
  sendTestPushNotification,
  subscribeToPushNotifications,
  unsubscribeFromPushNotifications,
} from '../services/pushNotifications'

const FILTERS = [
  { value: 'all',         label: 'Tất cả' },
  { value: 'water_low',   label: 'Mực nước' },
  { value: 'temperature', label: 'Nhiệt độ' },
  { value: 'device',      label: 'Thiết bị' },
  { value: 'automation',  label: 'Tự động' },
  { value: 'config',      label: 'Cấu hình' },
  { value: 'molting',     label: 'Cua lột' },
]

const ALERT_CONFIG = {
  molting: {
    icon: '🦀',
    label: 'CUA LỘT PHÁT HIỆN',
    color: 'var(--accent-red)',
    bg: 'rgba(239, 68, 68, 0.12)',
    border: 'rgba(239, 68, 68, 0.28)',
  },
  temp_high: {
    icon: '🌡️',
    label: 'NHIỆT ĐỘ CAO',
    color: 'var(--accent-amber)',
    bg: 'rgba(245, 158, 11, 0.12)',
    border: 'rgba(245, 158, 11, 0.28)',
  },
  temp_low: {
    icon: '❄️',
    label: 'NHIỆT ĐỘ THẤP',
    color: 'var(--accent-amber)',
    bg: 'rgba(245, 158, 11, 0.12)',
    border: 'rgba(245, 158, 11, 0.28)',
  },
  water_low: {
    icon: '💧',
    label: 'MỰC NƯỚC THẤP',
    color: 'var(--accent-amber)',
    bg: 'rgba(245, 158, 11, 0.12)',
    border: 'rgba(245, 158, 11, 0.28)',
  },
  device_offline: {
    icon: '⚠️',
    label: 'THIẾT BỊ OFFLINE',
    color: 'var(--accent-amber)',
    bg: 'rgba(245, 158, 11, 0.12)',
    border: 'rgba(245, 158, 11, 0.28)',
  },
  device_online: {
    icon: '✅',
    label: 'THIẾT BỊ ONLINE',
    color: 'var(--accent-green)',
    bg: 'rgba(34, 197, 94, 0.12)',
    border: 'rgba(34, 197, 94, 0.28)',
  },
  automation_water_fill_on: {
    icon: '💧',
    label: 'ĐANG BƠM TỰ ĐỘNG',
    color: 'var(--accent-blue)',
    bg: 'rgba(59, 130, 246, 0.12)',
    border: 'rgba(59, 130, 246, 0.28)',
  },
  automation_water_fill_off: {
    icon: '💧',
    label: 'BƠM TỰ ĐỘNG ĐÃ TẮT',
    color: 'var(--accent-green)',
    bg: 'rgba(34, 197, 94, 0.12)',
    border: 'rgba(34, 197, 94, 0.28)',
  },
  automation_cooling_fan_on: {
    icon: '🌀',
    label: 'QUẠT TỰ ĐỘNG ĐANG CHẠY',
    color: 'var(--accent-blue)',
    bg: 'rgba(59, 130, 246, 0.12)',
    border: 'rgba(59, 130, 246, 0.28)',
  },
  automation_cooling_fan_off: {
    icon: '🌀',
    label: 'QUẠT TỰ ĐỘNG ĐÃ TẮT',
    color: 'var(--accent-green)',
    bg: 'rgba(34, 197, 94, 0.12)',
    border: 'rgba(34, 197, 94, 0.28)',
  },
  config_saved: {
    icon: '✅',
    label: 'ĐÃ LƯU CẤU HÌNH',
    color: 'var(--accent-green)',
    bg: 'rgba(34, 197, 94, 0.12)',
    border: 'rgba(34, 197, 94, 0.28)',
  },
  config_error: {
    icon: '⚠️',
    label: 'LỖI CẤU HÌNH',
    color: 'var(--accent-amber)',
    bg: 'rgba(245, 158, 11, 0.12)',
    border: 'rgba(245, 158, 11, 0.28)',
  },
  default: {
    icon: '⚠️',
    label: 'CẢNH BÁO',
    color: 'var(--accent-amber)',
    bg: 'rgba(245, 158, 11, 0.12)',
    border: 'rgba(245, 158, 11, 0.28)',
  },
}

function getAlertConfig(type) {
  return ALERT_CONFIG[type] || ALERT_CONFIG.default
}

function formatTime(ts, pattern) {
  const date = new Date(ts)
  if (Number.isNaN(date.getTime())) return '—'
  return format(date, pattern)
}

function matchesFilter(alert, filter) {
  if (filter === 'all') return true
  if (filter === 'temperature') return ['temp_high', 'temp_low'].includes(alert.type)
  if (filter === 'device') return ['device_offline', 'device_online'].includes(alert.type)
  if (filter === 'automation') return alert.type?.startsWith('automation_')
  if (filter === 'config') return alert.type?.startsWith('config_')
  return alert.type === filter
}

function getPushErrorMessage(err) {
  const detail = err?.response?.data?.detail
  if (Array.isArray(detail)) return detail.map((item) => item.msg || item.message).join(', ')
  return detail || err?.message || 'Không xử lý được Web Push.'
}

function browserName(userAgent = '') {
  if (!userAgent) return 'Thiết bị'
  if (userAgent.includes('Edg/')) return 'Microsoft Edge'
  if (userAgent.includes('Chrome/')) return 'Chrome'
  if (userAgent.includes('Firefox/')) return 'Firefox'
  if (userAgent.includes('Safari/')) return 'Safari'
  return 'Trình duyệt'
}

function isIphoneSafari(userAgent = '') {
  return userAgent.includes('iPhone') && userAgent.includes('Safari')
}

function PushNotificationPanel() {
  const [status, setStatus] = useState({
    supported: true,
    permission: 'default',
    subscribed: false,
  })
  const [devices, setDevices] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const refresh = async () => {
    setIsLoading(true)
    setError('')
    try {
      const [nextStatus, nextDevices] = await Promise.all([
        getPushSubscriptionState(),
        listPushNotificationDevices(),
      ])
      setStatus(nextStatus)
      setDevices(nextDevices)
    } catch (err) {
      setError(getPushErrorMessage(err))
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    refresh()
  }, [])

  const enablePush = async () => {
    setIsLoading(true)
    setError('')
    setMessage('')
    try {
      await subscribeToPushNotifications()
      setMessage('Đã bật nhận notification trên thiết bị này.')
      await refresh()
    } catch (err) {
      setError(getPushErrorMessage(err))
      setIsLoading(false)
    }
  }

  const disablePush = async () => {
    setIsLoading(true)
    setError('')
    setMessage('')
    try {
      await unsubscribeFromPushNotifications()
      setMessage('Đã tắt notification trên thiết bị này.')
      await refresh()
    } catch (err) {
      setError(getPushErrorMessage(err))
      setIsLoading(false)
    }
  }

  const testPush = async () => {
    setIsLoading(true)
    setError('')
    setMessage('')
    try {
      const result = await sendTestPushNotification()
      setMessage(`Đã gửi thử: ${result.sent}/${result.attempted} thiết bị nhận.`)
      await refresh()
    } catch (err) {
      setError(getPushErrorMessage(err))
      setIsLoading(false)
    }
  }

  const permissionDenied = status.permission === 'denied'
  const statusLabel = !status.supported
    ? 'Không hỗ trợ'
    : status.subscribed
      ? 'Đã bật'
      : permissionDenied
        ? 'Bị chặn'
        : 'Chưa bật'

  return (
    <div className="card space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Smartphone size={17} style={{ color: 'var(--accent-blue)' }} />
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Cảnh báo điện thoại
            </h2>
            <span className={status.subscribed ? 'badge-green' : permissionDenied ? 'badge-red' : 'badge-gray'}>
              {statusLabel}
            </span>
          </div>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
            Trạng thái trên thiết bị hiện tại. Tài khoản này có {devices.filter((device) => device.enabled).length} thiết bị đang bật.
          </p>
          {typeof navigator !== 'undefined' && isIphoneSafari(navigator.userAgent) && (
            <p className="mt-1 text-xs" style={{ color: 'var(--accent-amber)' }}>
              iPhone Safari cần mở từ icon đã thêm vào Màn hình chính để nhận Web Push ổn định.
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={status.subscribed ? disablePush : enablePush}
            disabled={isLoading || !status.supported || permissionDenied}
            className={status.subscribed ? 'btn-ghost' : 'btn-primary'}
          >
            {status.subscribed ? <BellOff size={14} /> : <Bell size={14} />}
            {status.subscribed ? 'Tắt' : 'Bật'}
          </button>
          <button
            type="button"
            onClick={testPush}
            disabled={isLoading || devices.filter((device) => device.enabled).length === 0}
            className="btn-ghost"
          >
            <Send size={14} /> Gửi thử
          </button>
          <button type="button" onClick={refresh} disabled={isLoading} className="btn-ghost">
            <RefreshCw size={14} /> Làm mới
          </button>
        </div>
      </div>

      {(message || error || permissionDenied || !status.supported) && (
        <div
          className="rounded-lg border px-3 py-2 text-sm"
          style={{
            borderColor: error || permissionDenied ? 'rgba(239,68,68,0.35)' : 'var(--border)',
            color: error || permissionDenied ? 'var(--accent-red)' : 'var(--text-primary)',
          }}
        >
          {error ||
            message ||
            (!status.supported
              ? 'Trình duyệt này chưa hỗ trợ Web Push.'
              : 'Notification đang bị chặn trong cài đặt trình duyệt.')}
        </div>
      )}

      <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg-card-hover)' }}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            Thiết bị nhận thông báo
          </h3>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {devices.length} thiết bị
          </span>
        </div>

        {devices.length === 0 ? (
          <p className="py-3 text-sm" style={{ color: 'var(--text-muted)' }}>
            Chưa có thiết bị nào đăng ký nhận notification.
          </p>
        ) : (
          <div className="space-y-2">
            {devices.map((device) => (
              <div key={device.id} className="flex flex-col gap-2 rounded-lg border px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
                   style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                    {browserName(device.user_agent)}
                    {device.user_email ? ` · ${device.user_email}` : ''}
                  </p>
                  <p className="truncate text-xs font-mono" style={{ color: 'var(--text-muted)' }}>
                    ...{device.endpoint_tail}
                  </p>
                  <p className="truncate text-xs" style={{ color: device.last_error ? 'var(--accent-red)' : 'var(--text-muted)' }}>
                    {device.last_error
                      ? `Lỗi gần nhất: ${device.last_error}`
                      : device.last_success_at
                        ? `Gửi thành công: ${formatTime(device.last_success_at, 'HH:mm:ss dd/MM/yyyy')}`
                        : 'Chưa có lần gửi thành công'}
                  </p>
                </div>
                <span className={device.enabled ? 'badge-green' : 'badge-gray'}>
                  {device.enabled ? 'Đang bật' : 'Đã tắt'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export default function Alerts() {
  const [filter, setFilter] = useState('all')
  const alerts = useAlertStore((s) => s.alerts)
  const clearAlerts = useAlertStore((s) => s.clearAlerts)

  const filteredAlerts = useMemo(
    () => alerts.filter((alert) => matchesFilter(alert, filter)),
    [alerts, filter]
  )
  const waterLowCount = alerts.filter((alert) => alert.type === 'water_low').length
  const automationCount = alerts.filter((alert) => alert.type?.startsWith('automation_')).length
  const latestAlert = alerts[0]

  return (
    <div className="space-y-5 animate-fade-in">
      <PushNotificationPanel />

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
            Log cảnh báo
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>
            {alerts.length} bản ghi gần nhất
          </p>
        </div>
        <button
          onClick={clearAlerts}
          disabled={alerts.length === 0}
          className="btn-ghost self-start md:self-auto"
        >
          <Trash2 size={14} /> Xóa log
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="card">
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Tổng cảnh báo</p>
          <p className="sensor-value mt-2" style={{ color: 'var(--text-primary)' }}>
            {alerts.length}
          </p>
        </div>
        <div className="card">
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Tự động</p>
          <p className="sensor-value mt-2" style={{ color: 'var(--accent-blue)' }}>
            {automationCount}
          </p>
          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
            Mực nước thấp: {waterLowCount}
          </p>
        </div>
        <div className="card">
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Mới nhất</p>
          <p className="mt-2 text-sm font-mono" style={{ color: 'var(--text-primary)' }}>
            {latestAlert ? formatTime(latestAlert.ts, 'HH:mm:ss') : '—'}
          </p>
          <p className="text-xs mt-1 truncate" style={{ color: 'var(--text-muted)' }}>
            {latestAlert?.device_id || '—'}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((item) => (
          <button
            key={item.value}
            onClick={() => setFilter(item.value)}
            className={filter === item.value ? 'btn-primary' : 'btn-ghost'}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="card overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-4 sm:px-5"
             style={{ borderColor: 'var(--border)' }}>
          <h3 className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>
            Danh sách cảnh báo
          </h3>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {filteredAlerts.length} dòng
          </span>
        </div>

        {filteredAlerts.length === 0 ? (
          <div className="py-16 text-center">
            <AlertTriangle size={40} className="mx-auto mb-3"
                           style={{ color: 'var(--text-muted)', opacity: 0.35 }} />
            <p style={{ color: 'var(--text-muted)' }}>Chưa có cảnh báo</p>
          </div>
        ) : (
          <div>
            {filteredAlerts.map((alert) => {
              const config = getAlertConfig(alert.type)

              return (
                <div
                  key={alert.id}
                  className="grid grid-cols-[auto_1fr] gap-3 border-t px-4 py-4 sm:px-5 md:grid-cols-[auto_1fr_auto]"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <div
                    className="w-10 h-10 rounded-lg flex items-center justify-center text-lg"
                    style={{ background: config.bg, border: `1px solid ${config.border}` }}
                  >
                    {config.icon}
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold" style={{ color: config.color }}>
                        {config.label}
                      </span>
                      <span className="text-xs font-mono" style={{ color: 'var(--text-muted)' }}>
                        {alert.device_id || 'unknown'}
                      </span>
                    </div>
                    <p className="text-sm mt-1 break-words" style={{ color: 'var(--text-primary)' }}>
                      {alert.message || 'Không có nội dung'}
                    </p>
                  </div>

                  <div className="col-start-2 text-left md:col-start-auto md:text-right">
                    <p className="text-sm font-mono" style={{ color: 'var(--text-primary)' }}>
                      {formatTime(alert.ts, 'HH:mm:ss')}
                    </p>
                    <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      {formatTime(alert.ts, 'dd/MM/yyyy')}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
