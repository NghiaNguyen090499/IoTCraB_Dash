/**
 * @nhom     : cuaLot-system / Dashboard / Components
 * @chucnang : RelayControl — toggle bật/tắt 4 kênh relay
 *             RBAC-gated: viewer thấy badge "Chỉ xem", không có toggle
 *             Hiển thị tên kênh, trạng thái, loading state
 * @input    : deviceId (str) — ID device để publish MQTT command
 * @lienquan : dashboard/src/hooks/useAuth.js, dashboard/src/services/api.js
 * @alias    : relay, control, switch, toggle, rbac
 */

import { useEffect, useMemo, useState } from 'react'
import { Loader2, Lock } from 'lucide-react'
import api from '../services/api'
import { useAuth } from '../hooks/useAuth'
import { useDeviceConfig } from '../hooks/useDeviceConfig'
import { useAutomationStore } from '../store/automationStore'

const RELAY_FALLBACKS = [
  { id: 1, name: 'Bơm khí',   icon: '💨', description: 'Cung cấp oxy' },
  { id: 2, name: 'Máy quạt',  icon: '🌀', description: 'Làm mát' },
  { id: 3, name: 'Dự phòng 1', icon: '⚡', description: 'Relay phụ' },
  { id: 4, name: 'Dự phòng 2', icon: '⚡', description: 'Relay phụ' },
]

function iconForChannel(channel) {
  const text = `${channel.name || ''} ${channel.description || ''}`.toLowerCase()
  if (text.includes('quạt')) return '🌀'
  if (text.includes('bơm khí') || text.includes('oxy')) return '💨'
  if (text.includes('bơm') || text.includes('nước')) return '💧'
  return RELAY_FALLBACKS.find((item) => item.id === channel.id)?.icon || '⚡'
}

function normalizeRelayChannels(configChannels = []) {
  const byId = new Map(configChannels.map((channel) => [Number(channel.id), channel]))
  return RELAY_FALLBACKS.map((fallback) => {
    const channel = byId.get(fallback.id) || {}
    return {
      ...fallback,
      ...channel,
      id: fallback.id,
      icon: iconForChannel({ ...fallback, ...channel, id: fallback.id }),
    }
  })
}

function effectiveAutomationChannel(event, ruleName, config) {
  const configuredChannel = Number(config?.automation_rules?.[ruleName]?.channel)
  if ([1, 2, 3, 4].includes(configuredChannel)) return configuredChannel

  const eventChannel = Number(event?.channel)
  return [1, 2, 3, 4].includes(eventChannel) ? eventChannel : null
}

function automationRelayStates(status = {}, config) {
  return Object.entries(status).reduce((states, [key, event]) => {
    const ruleName = event?.rule_name || key
    const channel = effectiveAutomationChannel(event, ruleName, config)
    const eventChannel = Number(event?.channel)
    if (!channel) return states

    if ([1, 2, 3, 4].includes(eventChannel) && eventChannel !== channel) {
      states[eventChannel] = false
    }
    states[channel] = event.active === true || event.state === 'on'
    return states
  }, {})
}

function getAutomationEventByChannel(status = {}, config, channelId) {
  return Object.entries(status).find(([key, event]) => {
    const ruleName = event?.rule_name || key
    return effectiveAutomationChannel(event, ruleName, config) === channelId
  })?.[1]
}

function RelayToggle({ channel, isOn, disabled, loading, onToggle }) {
  return (
    <button
      onClick={() => !disabled && !loading && onToggle(!isOn)}
      disabled={disabled || loading}
      className={`
        relative inline-flex h-7 w-12 items-center rounded-full
        transition-all duration-300 cursor-pointer
        ${disabled ? 'opacity-40 cursor-not-allowed' : ''}
        ${isOn ? '' : ''}
      `}
      style={{ background: isOn ? 'var(--accent-green)' : 'var(--border)' }}
      aria-label={isOn ? 'Tắt relay' : 'Bật relay'}
    >
      {loading ? (
        <Loader2 size={12} className="mx-auto animate-spin text-white" />
      ) : (
        <span
          className="inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-300"
          style={{ transform: isOn ? 'translateX(22px)' : 'translateX(2px)' }}
        />
      )}
    </button>
  )
}

export default function RelayControl({ deviceId }) {
  const { canControl } = useAuth()
  const { data: config } = useDeviceConfig(deviceId)
  const automationStatus = useAutomationStore((s) => s.statuses[deviceId] || {})
  const [states,   setStates]   = useState({ 1: false, 2: false, 3: false, 4: false })
  const [loadings, setLoadings] = useState({ 1: false, 2: false, 3: false, 4: false })
  const [error, setError] = useState('')
  const relayChannels = useMemo(
    () => normalizeRelayChannels(config?.relay_channels),
    [config?.relay_channels],
  )

  useEffect(() => {
    const nextStates = automationRelayStates(automationStatus, config)
    if (Object.keys(nextStates).length === 0) return

    setStates((prev) => ({
      ...prev,
      ...nextStates,
    }))
  }, [automationStatus, config])

  const handleToggle = async (channel, newState) => {
    setLoadings((prev) => ({ ...prev, [channel]: true }))
    setError('')
    try {
      await api.post(`/control/${deviceId}/relay`, {
        channel,
        state: newState ? 'on' : 'off',
      })
      setStates((prev) => ({ ...prev, [channel]: newState }))
    } catch (err) {
      const message = err.response?.data?.detail || err.message || 'Không gửi được lệnh relay'
      console.error('[RelayControl] Lỗi:', message)
      setError(message)
    } finally {
      setLoadings((prev) => ({ ...prev, [channel]: false }))
    }
  }

  return (
    <div className="card h-full">
      {/* Header */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>
          Điều khiển thiết bị
        </h3>
        {!canControl && (
          <div className="flex items-center gap-1.5">
            <Lock size={13} style={{ color: 'var(--text-muted)' }} />
            <span className="badge-gray text-xs">Chỉ xem</span>
          </div>
        )}
      </div>

      {/* Relay channels */}
      <div className="space-y-3">
        {error && (
          <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </p>
        )}
        {relayChannels.map(({ id, name, icon, description }) => {
          const isOn    = states[id]
          const loading = loadings[id]
          const automationEvent = getAutomationEventByChannel(automationStatus, config, id)
          const isAutomationActive = (
            (automationEvent?.active === true || automationEvent?.state === 'on') &&
            automationEvent?.source !== 'manual'
          )

          return (
            <div
              key={id}
              className="flex items-center justify-between gap-3 rounded-xl p-3 transition-colors"
              style={{
                background:  isOn ? 'rgba(34,197,94,0.06)' : 'var(--bg-card-hover)',
                border:      `1px solid ${isOn ? 'rgba(34,197,94,0.2)' : 'var(--border)'}`,
              }}
            >
              {/* Left: icon + name */}
              <div className="flex min-w-0 items-center gap-3">
                <span className="shrink-0 text-xl">{icon}</span>
                <div className="min-w-0">
                  <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                    {name}
                  </p>
                  <p className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                    {description}
                  </p>
                </div>
              </div>

              {/* Right: status + toggle */}
              <div className="flex shrink-0 items-center gap-3">
                <div className="text-right">
                  <p
                    className="text-xs font-medium"
                    style={{ color: isOn ? 'var(--accent-green)' : 'var(--text-muted)' }}
                  >
                    {isOn ? 'BẬT' : 'TẮT'}
                  </p>
                  {isAutomationActive && (
                    <p className="text-[10px]" style={{ color: 'var(--accent-blue)' }}>
                      Tự động
                    </p>
                  )}
                </div>

                {canControl ? (
                  <RelayToggle
                    channel={id}
                    isOn={isOn}
                    disabled={false}
                    loading={loading}
                    onToggle={(v) => handleToggle(id, v)}
                  />
                ) : (
                  <div
                    className="h-7 w-12 rounded-full flex items-center justify-center"
                    style={{ background: 'var(--border)' }}
                  >
                    <Lock size={12} style={{ color: 'var(--text-muted)' }} />
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
