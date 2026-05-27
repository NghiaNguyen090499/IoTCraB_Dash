/**
 * @nhom     : cuaLot-system / Dashboard / Pages
 * @chucnang : Trang Dashboard chính — tổng quan realtime
 *             Chỉ hiển thị dữ liệu thực từ MQTT/REST
 * @lienquan : SensorCard, CameraFeed, RelayControl, SensorChart
 * @alias    : dashboard, home, overview, main, page
 */

import { useState, useEffect } from 'react'
import { useMqtt } from '../hooks/useMqtt'
import { useSensorHistory, useSensorLatest } from '../hooks/useSensor'
import SensorCard from '../components/SensorCard'
import CameraFeed from '../components/CameraFeed'
import RelayControl from '../components/RelayControl'
import SensorChart from '../components/SensorChart'
import WaterLevelGauge from '../components/WaterLevelGauge'
import { subHours, formatISO, format } from 'date-fns'
import { Droplets, Fan, Wifi, WifiOff } from 'lucide-react'
import { useAutomationStore } from '../store/automationStore'

const SENSOR_DEVICE_ID = import.meta.env.VITE_SENSOR_DEVICE_ID || import.meta.env.VITE_DEFAULT_DEVICE_ID || 'esp32_devkit_001'
const CONTROL_DEVICE_ID = import.meta.env.VITE_CONTROL_DEVICE_ID || SENSOR_DEVICE_ID
const CAMERA_DEVICE_ID = import.meta.env.VITE_CAMERA_DEVICE_ID || 'esp32cam_001'

function formatAutomationValue(ruleName, value) {
  if (value === undefined || value === null) return '-'
  const numberValue = Number(value)
  if (!Number.isFinite(numberValue)) return '-'
  if (ruleName === 'water_fill') return `${numberValue.toFixed(0)}%`
  return `${numberValue.toFixed(1)}°C`
}

function AutomationRuntimeStatus({ status }) {
  const waterFill = status.water_fill
  const coolingFan = status.cooling_fan
  const isPumping = waterFill?.active === true || waterFill?.state === 'on'
  const isFanRunning = coolingFan?.active === true || coolingFan?.state === 'on'
  const waterFillActiveLabel = waterFill?.source === 'manual' ? 'Bật tay' : 'Đang bơm'
  const coolingFanActiveLabel = coolingFan?.source === 'manual' ? 'Bật tay' : 'Đang chạy'

  const items = [
    {
      key: 'water_fill',
      label: 'Bơm tự động',
      activeLabel: waterFillActiveLabel,
      idleLabel: waterFill ? 'Đang chờ' : 'Chưa có trạng thái',
      active: isPumping,
      event: waterFill,
      icon: Droplets,
      color: 'var(--accent-blue)',
      value: formatAutomationValue('water_fill', waterFill?.sensor_value),
    },
    {
      key: 'cooling_fan',
      label: 'Quạt tự động',
      activeLabel: coolingFanActiveLabel,
      idleLabel: coolingFan ? 'Đang chờ' : 'Chưa có trạng thái',
      active: isFanRunning,
      event: coolingFan,
      icon: Fan,
      color: 'var(--accent-amber)',
      value: formatAutomationValue('cooling_fan', coolingFan?.sensor_value),
    },
  ]

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {items.map(({ key, label, activeLabel, idleLabel, active, event, icon: Icon, color, value }) => (
        <div
          key={key}
          className="rounded-xl border p-4 transition-colors"
          style={{
            borderColor: active ? color : 'var(--border)',
            background: active ? 'rgba(59,130,246,0.08)' : 'var(--bg-card)',
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg" style={{ background: 'var(--bg-card-hover)' }}>
                <Icon size={18} style={{ color }} />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {label}
                </p>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                  {event?.channel ? `Relay ${event.channel}` : 'Chưa có relay'}
                  {event?.sensor_value !== undefined ? ` · ${value}` : ''}
                </p>
              </div>
            </div>
            <span className={active ? 'badge-green' : 'badge-gray'}>
              {active ? activeLabel : idleLabel}
            </span>
          </div>
        </div>
      ))}
    </div>
  )
}

function DeviceConnectionStatus({ status }) {
  const isOnline = status?.online === true || status?.status === 'online'
  const isOffline = status?.online === false || status?.status === 'offline'
  const badgeClass = isOnline ? 'badge-green' : isOffline ? 'badge-red' : 'badge-gray'
  const label = isOnline ? 'Online' : isOffline ? 'Offline' : 'Chưa có heartbeat'
  const Icon = isOffline ? WifiOff : Wifi
  const iconColor = isOnline ? 'var(--accent-green)' : isOffline ? 'var(--accent-amber)' : 'var(--text-muted)'
  const lastSeen = status?.ts ? new Date(status.ts).toLocaleTimeString('vi-VN') : '—'
  const uptime = Number.isFinite(Number(status?.uptime))
    ? `${Math.floor(Number(status.uptime) / 60)} phút`
    : '—'

  return (
    <div
      className="rounded-lg border px-3 py-2"
      style={{ background: 'var(--bg-card)', borderColor: isOffline ? 'rgba(245, 158, 11, 0.45)' : 'var(--border)' }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Icon size={15} style={{ color: iconColor }} />
        <span className={badgeClass}>{label}</span>
        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Lần cập nhật: {lastSeen}
        </span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs" style={{ color: 'var(--text-muted)' }}>
        <span>RSSI: {status?.wifi_rssi ?? '—'} dBm</span>
        <span>Uptime: {uptime}</span>
        {status?.reason && <span>Lý do: {status.reason}</span>}
      </div>
    </div>
  )
}

export default function Dashboard() {
  const { sensorData, deviceStatus } = useMqtt(SENSOR_DEVICE_ID)
  const automationStatus = useAutomationStore((s) => s.statuses[CONTROL_DEVICE_ID] || {})
  const [historyEnd, setHistoryEnd] = useState(() => new Date())

  useEffect(() => {
    const timer = setInterval(() => setHistoryEnd(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])

  // Lịch sử 24h
  const from = formatISO(subHours(historyEnd, 24))
  const to   = formatISO(historyEnd)
  const { data: historyResp, isLoading: histLoading, isError } = useSensorHistory(SENSOR_DEVICE_ID, from, to, '10m')
  const { data: latestSensor, isLoading: latestLoading } = useSensorLatest(SENSOR_DEVICE_ID)

  // MQTT realtime ưu tiên cao nhất, nhưng merge theo từng field để reload không làm mất
  // temp_water khi topic khác tới trước topic water.
  const displayData = (latestSensor || sensorData)
    ? { ...(latestSensor || {}), ...(sensorData || {}) }
    : null
  const historyData = isError ? [] : (historyResp?.data || [])
  const hasSensorData = Boolean(displayData)
  const sensorLoading = !sensorData && latestLoading

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Page title */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
            Tổng quan
          </h1>
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm" style={{ color: 'var(--text-muted)' }}>
            <span>
              Sensor: <span className="font-mono break-all">{SENSOR_DEVICE_ID}</span>
              {CAMERA_DEVICE_ID !== SENSOR_DEVICE_ID && (
                <>
                  {' · '}
                  Camera: <span className="font-mono break-all">{CAMERA_DEVICE_ID}</span>
                </>
              )}
            </span>
            {!hasSensorData && (
              <span className="rounded-full px-2 py-0.5 text-xs"
                    style={{ background: 'rgba(245,158,11,0.15)', color: 'var(--accent-amber)' }}>
                Chờ dữ liệu thực
              </span>
            )}
          </p>
        </div>
        <div className="text-xs sm:text-right" style={{ color: 'var(--text-muted)' }}>
          {format(historyEnd, 'EEEE, dd/MM/yyyy', { locale: undefined })}
        </div>
      </div>

      <DeviceConnectionStatus status={deviceStatus} />

      <AutomationRuntimeStatus status={automationStatus} />

      {/* ── Row 1: Sensor Cards ─────────────────────────────── */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <SensorCard
          label="Nhiệt độ nước"
          value={displayData?.temp_water}
          unit="°C"
          icon="💧"
          min={15}
          max={40}
          warnBuffer={5}
          subText="DS18B20 IP67"
          isLoading={sensorLoading}
        />
        <SensorCard
          label="Nhiệt độ không khí"
          value={displayData?.temp_air}
          unit="°C"
          icon="🌡️"
          min={10}
          max={45}
          warnBuffer={5}
          subText="DHT11"
          isLoading={sensorLoading}
        />
        <SensorCard
          label="Độ ẩm không khí"
          value={displayData?.humidity}
          unit="%"
          icon="💨"
          min={40}
          max={95}
          warnBuffer={10}
          subText="DHT11"
          isLoading={sensorLoading}
        />
        <WaterLevelGauge
          percent={displayData?.water_level_percent}
          raw={displayData?.water_level_raw}
        />
      </div>

      {/* ── Row 2: Camera + Relay ───────────────────────────── */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <CameraFeed deviceId={CAMERA_DEVICE_ID} />
        </div>
        <div>
          <RelayControl deviceId={CONTROL_DEVICE_ID} />
        </div>
      </div>

      {/* ── Row 3: Chart ────────────────────────────────────── */}
      <SensorChart data={historyData} isLoading={histLoading && !isError} />
    </div>
  )
}
