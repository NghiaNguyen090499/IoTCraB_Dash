/**
 * @nhom     : cuaLot-system / Dashboard / Pages
 * @chucnang : Trang Devices — danh sách thiết bị, cảm biến đang kết nối,
 *             cấu hình relay và rule tự động bơm/quạt
 * @lienquan : dashboard/src/hooks/useSensor.js, dashboard/src/hooks/useDeviceConfig.js
 * @alias    : devices, esp32, relay, automation, sensors, page
 */

import { useEffect, useMemo, useState } from 'react'
import {
  Cpu,
  Droplets,
  Fan,
  MapPin,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Thermometer,
  Wifi,
  WifiOff,
} from 'lucide-react'
import { format } from 'date-fns'
import { useDevices } from '../hooks/useSensor'
import { useAuth } from '../hooks/useAuth'
import { useDeviceConfig, useUpdateDeviceConfig } from '../hooks/useDeviceConfig'
import { useAlertStore } from '../store/alertStore'

const DEFAULT_RELAY_CHANNELS = [
  { id: 1, name: 'Bơm khí', description: 'Cung cấp oxy' },
  { id: 2, name: 'Máy quạt', description: 'Làm mát' },
  { id: 3, name: 'Dự phòng 1', description: 'Relay phụ' },
  { id: 4, name: 'Dự phòng 2', description: 'Relay phụ' },
]

const DEFAULT_AUTOMATION_RULES = {
  water_fill: {
    enabled: false,
    channel: 1,
    start_below: 20,
    stop_at_or_above: 80,
  },
  cooling_fan: {
    enabled: false,
    channel: 2,
    metric: 'temp_air',
    start_above: 35,
    stop_at_or_below: 32,
  },
}

const DEFAULT_MQTT_CONFIG = {
  lwt_keepalive_sec: 10,
}

const SENSOR_LABELS = {
  dht11: 'DHT11: nhiệt độ/độ ẩm',
  ds18b20: 'DS18B20: nhiệt độ nước',
  water_level: 'Mực nước',
}

const SENSOR_ICONS = {
  dht11: Thermometer,
  ds18b20: Thermometer,
  water_level: Droplets,
}

function formatDate(value, pattern = 'HH:mm dd/MM') {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return format(date, pattern)
}

function normalizeRelayChannels(channels = []) {
  const byId = new Map(channels.map((channel) => [Number(channel.id), channel]))
  return DEFAULT_RELAY_CHANNELS.map((fallback) => ({
    ...fallback,
    ...(byId.get(fallback.id) || {}),
    id: fallback.id,
  }))
}

function normalizeAutomationRules(rules = {}) {
  return {
    water_fill: {
      ...DEFAULT_AUTOMATION_RULES.water_fill,
      ...(rules.water_fill || {}),
    },
    cooling_fan: {
      ...DEFAULT_AUTOMATION_RULES.cooling_fan,
      ...(rules.cooling_fan || {}),
    },
  }
}

function buildForm(deviceId, config) {
  return {
    name: config?.name || deviceId || '',
    location: config?.location || '',
    relay_channels: normalizeRelayChannels(config?.relay_channels),
    automation_rules: normalizeAutomationRules(config?.automation_rules),
    mqtt_config: {
      ...DEFAULT_MQTT_CONFIG,
      ...(config?.mqtt_config || {}),
    },
  }
}

function toNumber(value, fallback) {
  const num = Number(value)
  return Number.isFinite(num) ? num : fallback
}

function buildPayload(form, deviceId) {
  return {
    name: form.name.trim() || deviceId,
    location: form.location.trim(),
    relay_channels: form.relay_channels.map((channel) => ({
      id: Number(channel.id),
      name: channel.name.trim(),
      description: channel.description?.trim() || null,
    })),
    automation_rules: {
      water_fill: {
        enabled: Boolean(form.automation_rules.water_fill.enabled),
        channel: Number(form.automation_rules.water_fill.channel),
        start_below: toNumber(form.automation_rules.water_fill.start_below, 20),
        stop_at_or_above: toNumber(form.automation_rules.water_fill.stop_at_or_above, 80),
      },
      cooling_fan: {
        enabled: Boolean(form.automation_rules.cooling_fan.enabled),
        channel: Number(form.automation_rules.cooling_fan.channel),
        metric: form.automation_rules.cooling_fan.metric,
        start_above: toNumber(form.automation_rules.cooling_fan.start_above, 35),
        stop_at_or_below: toNumber(form.automation_rules.cooling_fan.stop_at_or_below, 32),
      },
    },
    mqtt_config: {
      lwt_keepalive_sec: toNumber(form.mqtt_config.lwt_keepalive_sec, DEFAULT_MQTT_CONFIG.lwt_keepalive_sec),
    },
  }
}

function validateConfigPayload(payload) {
  const errors = []
  const relayIds = payload.relay_channels.map((channel) => channel.id)

  if (relayIds.length !== new Set(relayIds).size) {
    errors.push('Danh sách relay không được trùng ID.')
  }

  if (payload.relay_channels.some((channel) => !channel.name)) {
    errors.push('Tên relay không được để trống.')
  }

  const { water_fill: waterFill, cooling_fan: coolingFan } = payload.automation_rules
  if (waterFill.stop_at_or_above <= waterFill.start_below) {
    errors.push('Ngưỡng tắt bơm phải lớn hơn ngưỡng bật bơm.')
  }

  if (coolingFan.stop_at_or_below >= coolingFan.start_above) {
    errors.push('Ngưỡng tắt quạt phải nhỏ hơn ngưỡng bật quạt.')
  }

  if (waterFill.enabled && coolingFan.enabled && waterFill.channel === coolingFan.channel) {
    errors.push('Bơm tự động và quạt tự động không được dùng cùng một relay.')
  }

  if (payload.mqtt_config.lwt_keepalive_sec < 5 || payload.mqtt_config.lwt_keepalive_sec > 300) {
    errors.push('LWT keepalive phải trong khoảng 5-300 giây.')
  }

  return errors
}

function SensorBadge({ sensor }) {
  const Icon = SENSOR_ICONS[sensor.type] || Cpu
  const label = SENSOR_LABELS[sensor.type] || sensor.type || 'Cảm biến'
  const online = sensor.status === 'online'

  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2 py-1 text-xs ${
        online ? 'text-green-400' : 'text-slate-400'
      }`}
      style={{
        background: online ? 'rgba(34,197,94,0.08)' : 'var(--bg-card-hover)',
        borderColor: online ? 'rgba(34,197,94,0.22)' : 'var(--border)',
      }}
      title={`Lần cuối: ${formatDate(sensor.last_seen, 'HH:mm:ss dd/MM/yyyy')}`}
    >
      <Icon size={12} className="shrink-0" />
      <span className="truncate">{label}</span>
    </span>
  )
}

function DeviceCard({ device, selected, onSelect }) {
  const online = device.status === 'online'
  const sensors = Array.isArray(device.sensors) ? device.sensors : []

  return (
    <button
      type="button"
      onClick={onSelect}
      className="card w-full text-left transition-colors"
      style={{
        borderColor: selected ? 'var(--accent-blue)' : 'var(--border)',
        background: selected ? 'rgba(59,130,246,0.08)' : 'var(--bg-card)',
      }}
    >
      <div className="flex flex-col gap-3 min-[420px]:flex-row min-[420px]:items-start min-[420px]:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{ background: 'var(--bg-card-hover)' }}
          >
            <Cpu size={20} style={{ color: 'var(--accent-blue)' }} />
          </div>
          <div className="min-w-0">
            <p className="truncate font-mono text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              {device.device_id}
            </p>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              ESP32 / sensor node
            </p>
          </div>
        </div>

        <span className={`${online ? 'badge-green' : 'badge-gray'} self-start`}>
          {online ? (
            <>
              <Wifi size={12} /> Online
            </>
          ) : (
            <>
              <WifiOff size={12} /> Offline
            </>
          )}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 border-t pt-4 min-[420px]:grid-cols-2" style={{ borderColor: 'var(--border)' }}>
        <div>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Lần cuối gặp</p>
          <p className="mt-0.5 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
            {formatDate(device.last_seen)}
          </p>
        </div>
        <div>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Cảm biến</p>
          <p className="mt-0.5 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
            {sensors.length} đang ghi nhận
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {sensors.length > 0 ? (
          sensors.map((sensor) => <SensorBadge key={sensor.type} sensor={sensor} />)
        ) : (
          <span className="badge-gray">Chưa có cảm biến trong 24h</span>
        )}
      </div>
    </button>
  )
}

function FieldLabel({ children }) {
  return (
    <label className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
      {children}
    </label>
  )
}

function ConfigPanel({ deviceId, device }) {
  const { canControl } = useAuth()
  const { data: config, isLoading, isError, error } = useDeviceConfig(deviceId)
  const updateConfig = useUpdateDeviceConfig(deviceId)
  const addAlert = useAlertStore((s) => s.addAlert)
  const [form, setForm] = useState(() => buildForm(deviceId))
  const [formError, setFormError] = useState('')
  const [savedMessage, setSavedMessage] = useState('')

  useEffect(() => {
    setForm(buildForm(deviceId, config))
    setFormError('')
    setSavedMessage('')
  }, [deviceId, config])

  const relayOptions = useMemo(
    () => form.relay_channels.map((channel) => ({ id: channel.id, label: `${channel.id} - ${channel.name}` })),
    [form.relay_channels],
  )

  const patchForm = (patch) => {
    setForm((prev) => ({ ...prev, ...patch }))
    setFormError('')
    setSavedMessage('')
  }

  const patchRelay = (relayId, patch) => {
    setForm((prev) => ({
      ...prev,
      relay_channels: prev.relay_channels.map((channel) =>
        channel.id === relayId ? { ...channel, ...patch } : channel,
      ),
    }))
    setFormError('')
    setSavedMessage('')
  }

  const patchRule = (rule, patch) => {
    setForm((prev) => ({
      ...prev,
      automation_rules: {
        ...prev.automation_rules,
        [rule]: {
          ...prev.automation_rules[rule],
          ...patch,
        },
      },
    }))
    setFormError('')
    setSavedMessage('')
  }

  const patchMqttConfig = (patch) => {
    setForm((prev) => ({
      ...prev,
      mqtt_config: {
        ...prev.mqtt_config,
        ...patch,
      },
    }))
    setFormError('')
    setSavedMessage('')
  }

  const handleSave = async () => {
    const payload = buildPayload(form, deviceId)
    const errors = validateConfigPayload(payload)
    if (errors.length) {
      setFormError(errors[0])
      addAlert({
        type: 'config_error',
        device_id: deviceId,
        message: errors[0],
      })
      return
    }

    try {
      await updateConfig.mutateAsync(payload)
      setSavedMessage('Đã lưu cấu hình thiết bị.')
      addAlert({
        type: 'config_saved',
        device_id: deviceId,
        message: 'Đã lưu cấu hình điều khiển, relay và rule tự động.',
      })
    } catch (err) {
      const message = err.response?.data?.detail || 'Không lưu được cấu hình thiết bị.'
      setFormError(message)
      addAlert({
        type: 'config_error',
        device_id: deviceId,
        message,
      })
    }
  }

  if (!deviceId) {
    return (
      <div className="card flex min-h-[320px] items-center justify-center text-center">
        <div>
          <Cpu size={36} className="mx-auto mb-3" style={{ color: 'var(--text-muted)', opacity: 0.5 }} />
          <p style={{ color: 'var(--text-muted)' }}>Chọn một thiết bị để cấu hình</p>
        </div>
      </div>
    )
  }

  return (
    <div className="card space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <SlidersHorizontal size={17} style={{ color: 'var(--accent-blue)' }} />
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Cấu hình điều khiển
            </h2>
          </div>
          <p className="mt-1 truncate font-mono text-xs" style={{ color: 'var(--text-muted)' }}>
            {deviceId}
          </p>
        </div>
        <span className={device?.status === 'online' ? 'badge-green' : 'badge-gray'}>
          {device?.status === 'online' ? 'Đang kết nối' : 'Không phản hồi'}
        </span>
      </div>

      {isError && (
        <div className="rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'rgba(239,68,68,0.35)', color: 'var(--accent-red)' }}>
          {error?.response?.data?.detail || 'Không tải được cấu hình thiết bị.'}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <FieldLabel>Tên thiết bị</FieldLabel>
          <input
            className="input"
            value={form.name}
            onChange={(e) => patchForm({ name: e.target.value })}
            disabled={!canControl || isLoading}
          />
        </div>
        <div className="space-y-1.5">
          <FieldLabel>Vị trí</FieldLabel>
          <div className="relative">
            <MapPin size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
            <input
              className="input pl-9"
              value={form.location}
              onChange={(e) => patchForm({ location: e.target.value })}
              placeholder="Khu A / bể 1"
              disabled={!canControl || isLoading}
            />
          </div>
        </div>
      </div>

      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            Relay trên thiết bị
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {form.relay_channels.map((channel) => (
            <div key={channel.id} className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg-card-hover)' }}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="badge-blue">Relay {channel.id}</span>
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Kênh {channel.id}</span>
              </div>
              <div className="space-y-2">
                <input
                  className="input"
                  value={channel.name}
                  onChange={(e) => patchRelay(channel.id, { name: e.target.value })}
                  disabled={!canControl || isLoading}
                />
                <input
                  className="input"
                  value={channel.description || ''}
                  onChange={(e) => patchRelay(channel.id, { description: e.target.value })}
                  placeholder="Mô tả dây đấu"
                  disabled={!canControl || isLoading}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            Bơm nước tự động
          </h3>
        </div>

        <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg-card-hover)' }}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Droplets size={16} style={{ color: 'var(--accent-blue)' }} />
              <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Water fill</span>
            </div>
            <button
              type="button"
              className={`toggle-switch ${form.automation_rules.water_fill.enabled ? 'toggle-switch-on' : 'toggle-switch-off'}`}
              onClick={() => canControl && patchRule('water_fill', { enabled: !form.automation_rules.water_fill.enabled })}
              disabled={!canControl || isLoading}
              aria-label="Bật tắt bơm tự động"
            >
              <span
                className="toggle-thumb"
                style={{ transform: form.automation_rules.water_fill.enabled ? 'translateX(22px)' : 'translateX(4px)' }}
              />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <FieldLabel>Relay bơm</FieldLabel>
              <select
                className="input"
                value={form.automation_rules.water_fill.channel}
                onChange={(e) => patchRule('water_fill', { channel: Number(e.target.value) })}
                disabled={!canControl || isLoading}
              >
                {relayOptions.map((option) => (
                  <option key={option.id} value={option.id}>{option.label}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <FieldLabel>Bật khi dưới (%)</FieldLabel>
              <input
                type="number"
                min="0"
                max="100"
                className="input"
                value={form.automation_rules.water_fill.start_below}
                onChange={(e) => patchRule('water_fill', { start_below: e.target.value })}
                disabled={!canControl || isLoading}
              />
            </div>
            <div className="space-y-1.5">
              <FieldLabel>Tắt khi đạt (%)</FieldLabel>
              <input
                type="number"
                min="0"
                max="100"
                className="input"
                value={form.automation_rules.water_fill.stop_at_or_above}
                onChange={(e) => patchRule('water_fill', { stop_at_or_above: e.target.value })}
                disabled={!canControl || isLoading}
              />
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            Quạt làm mát tự động
          </h3>
        </div>

        <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg-card-hover)' }}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Fan size={16} style={{ color: 'var(--accent-amber)' }} />
              <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Cooling fan</span>
            </div>
            <button
              type="button"
              className={`toggle-switch ${form.automation_rules.cooling_fan.enabled ? 'toggle-switch-on' : 'toggle-switch-off'}`}
              onClick={() => canControl && patchRule('cooling_fan', { enabled: !form.automation_rules.cooling_fan.enabled })}
              disabled={!canControl || isLoading}
              aria-label="Bật tắt quạt tự động"
            >
              <span
                className="toggle-thumb"
                style={{ transform: form.automation_rules.cooling_fan.enabled ? 'translateX(22px)' : 'translateX(4px)' }}
              />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="space-y-1.5">
              <FieldLabel>Relay quạt</FieldLabel>
              <select
                className="input"
                value={form.automation_rules.cooling_fan.channel}
                onChange={(e) => patchRule('cooling_fan', { channel: Number(e.target.value) })}
                disabled={!canControl || isLoading}
              >
                {relayOptions.map((option) => (
                  <option key={option.id} value={option.id}>{option.label}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <FieldLabel>Cảm biến</FieldLabel>
              <select
                className="input"
                value={form.automation_rules.cooling_fan.metric}
                onChange={(e) => patchRule('cooling_fan', { metric: e.target.value })}
                disabled={!canControl || isLoading}
              >
                <option value="temp_air">Nhiệt độ không khí</option>
                <option value="temp_water">Nhiệt độ nước</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <FieldLabel>Bật khi trên (°C)</FieldLabel>
              <input
                type="number"
                className="input"
                value={form.automation_rules.cooling_fan.start_above}
                onChange={(e) => patchRule('cooling_fan', { start_above: e.target.value })}
                disabled={!canControl || isLoading}
              />
            </div>
            <div className="space-y-1.5">
              <FieldLabel>Tắt khi dưới (°C)</FieldLabel>
              <input
                type="number"
                className="input"
                value={form.automation_rules.cooling_fan.stop_at_or_below}
                onChange={(e) => patchRule('cooling_fan', { stop_at_or_below: e.target.value })}
                disabled={!canControl || isLoading}
              />
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            MQTT LWT
          </h3>
        </div>

        <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg-card-hover)' }}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(160px,240px),1fr]">
            <div className="space-y-1.5">
              <FieldLabel>Keepalive LWT (giây)</FieldLabel>
              <input
                type="number"
                min="5"
                max="300"
                className="input"
                value={form.mqtt_config.lwt_keepalive_sec}
                onChange={(e) => patchMqttConfig({ lwt_keepalive_sec: e.target.value })}
                disabled={!canControl || isLoading}
              />
            </div>
            <div className="flex items-center">
              <span className="badge-blue">
                Offline sau khoảng {Math.ceil(Number(form.mqtt_config.lwt_keepalive_sec || 0) * 1.5)} giây
              </span>
            </div>
          </div>
        </div>
      </section>

      {(formError || savedMessage || !canControl) && (
        <div
          className="rounded-lg border px-3 py-2 text-sm"
          style={{
            borderColor: formError ? 'rgba(239,68,68,0.35)' : 'var(--border)',
            color: formError ? 'var(--accent-red)' : savedMessage ? 'var(--accent-green)' : 'var(--text-muted)',
          }}
        >
          {formError || savedMessage || 'Tài khoản hiện tại chỉ được xem cấu hình.'}
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          className="btn-primary"
          onClick={handleSave}
          disabled={!canControl || isLoading || updateConfig.isPending}
        >
          <Save size={14} />
          {updateConfig.isPending ? 'Đang lưu...' : 'Lưu cấu hình'}
        </button>
      </div>
    </div>
  )
}

export default function Devices() {
  const { data: devices = [], isLoading, refetch } = useDevices()
  const [selectedDeviceId, setSelectedDeviceId] = useState('')

  useEffect(() => {
    if (!selectedDeviceId && devices.length > 0) {
      setSelectedDeviceId(devices[0].device_id)
    }
  }, [devices, selectedDeviceId])

  const selectedDevice = devices.find((device) => device.device_id === selectedDeviceId)

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
            Thiết bị
          </h1>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            {devices.length} thiết bị, hiển thị cảm biến đang gửi dữ liệu trong 24 giờ gần nhất
          </p>
        </div>
        <button onClick={() => refetch()} className="btn-ghost self-start sm:self-auto">
          <RefreshCw size={14} /> Làm mới
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(320px,420px),1fr]">
        <div className="space-y-3">
          {isLoading ? (
            [1, 2, 3].map((i) => (
              <div
                key={i}
                className="card h-36 animate-pulse"
                style={{ background: 'var(--bg-card-hover)' }}
              />
            ))
          ) : (
            devices.map((device) => (
              <DeviceCard
                key={device.device_id}
                device={device}
                selected={device.device_id === selectedDeviceId}
                onSelect={() => setSelectedDeviceId(device.device_id)}
              />
            ))
          )}

          {devices.length === 0 && !isLoading && (
            <div className="card py-12 text-center">
              <Cpu size={40} className="mx-auto mb-3" style={{ color: 'var(--text-muted)', opacity: 0.4 }} />
              <p style={{ color: 'var(--text-muted)' }}>Chưa phát hiện thiết bị nào</p>
            </div>
          )}
        </div>

        <ConfigPanel deviceId={selectedDeviceId} device={selectedDevice} />
      </div>
    </div>
  )
}
