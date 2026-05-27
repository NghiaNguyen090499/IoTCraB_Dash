/**
 * @nhom     : cuaLot-system / Dashboard / Pages
 * @chucnang : Trang History — xem lịch sử cảm biến theo khoảng thời gian
 *             Date range picker + interval selector + chart + table
 * @lienquan : dashboard/src/hooks/useSensor.js
 * @alias    : history, sensor, chart, table, page
 */

import { useEffect, useState } from 'react'
import { useSensorHistory } from '../hooks/useSensor'
import SensorChart from '../components/SensorChart'
import { RefreshCw } from 'lucide-react'
import { format, subHours, subDays, formatISO } from 'date-fns'

const DEVICE_ID = import.meta.env.VITE_SENSOR_DEVICE_ID || import.meta.env.VITE_DEFAULT_DEVICE_ID || 'esp32_devkit_001'

const PRESETS = [
  { label: '1 giờ',  from: (base) => subHours(base, 1),  interval: '1m'  },
  { label: '6 giờ',  from: (base) => subHours(base, 6),  interval: '5m'  },
  { label: '24 giờ', from: (base) => subHours(base, 24), interval: '10m' },
  { label: '7 ngày', from: (base) => subDays(base, 7),   interval: '1h'  },
]

export default function History() {
  const [preset, setPreset]   = useState(2) // Mặc định 24h
  const [rangeEnd, setRangeEnd] = useState(() => new Date())

  useEffect(() => {
    const timer = setInterval(() => setRangeEnd(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])

  const selectedPreset = PRESETS[preset]
  const fromTime = formatISO(selectedPreset.from(rangeEnd))
  const toTime   = formatISO(rangeEnd)

  const { data, isLoading } = useSensorHistory(
    DEVICE_ID, fromTime, toTime, selectedPreset.interval
  )
  const rows = data?.data || []

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
            Lịch sử cảm biến
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Cập nhật: {format(rangeEnd, 'HH:mm:ss dd/MM/yyyy')}
          </p>
        </div>
        <button onClick={() => setRangeEnd(new Date())} className="btn-ghost self-start sm:self-auto">
          <RefreshCw size={14} /> Làm mới
        </button>
      </div>

      {/* Preset buttons */}
      <div className="flex flex-wrap gap-2">
        {PRESETS.map((p, i) => (
          <button
            key={i}
            onClick={() => {
              setPreset(i)
              setRangeEnd(new Date())
            }}
            className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-all ${
              preset === i ? 'btn-primary' : 'btn-ghost'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Chart */}
      <SensorChart data={rows} isLoading={isLoading} />

      {/* Table */}
      <div className="card overflow-hidden p-0">
        <div className="border-b px-4 py-4 sm:px-5" style={{ borderColor: 'var(--border)' }}>
          <h3 className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>
            Bảng dữ liệu ({rows.length} bản ghi)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-[560px] w-full text-sm">
            <thead>
              <tr style={{ background: 'var(--bg-card-hover)' }}>
                {['Thời gian', 'Nhiệt độ nước (°C)', 'Nhiệt độ KK (°C)', 'Độ ẩm (%)'].map((h) => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-medium"
                      style={{ color: 'var(--text-muted)' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 100).map((row, i) => (
                <tr key={i}
                    className="border-t transition-colors hover:bg-white/5"
                    style={{ borderColor: 'var(--border)' }}>
                  <td className="px-4 py-2.5 font-mono text-xs" style={{ color: 'var(--text-muted)' }}>
                    {format(new Date(row.ts), 'HH:mm dd/MM')}
                  </td>
                  <td className="px-4 py-2.5 font-mono" style={{ color: '#3b82f6' }}>
                    {row.temp_water?.toFixed(2) ?? '—'}
                  </td>
                  <td className="px-4 py-2.5 font-mono" style={{ color: '#f59e0b' }}>
                    {row.temp_air?.toFixed(1) ?? '—'}
                  </td>
                  <td className="px-4 py-2.5 font-mono" style={{ color: '#22c55e' }}>
                    {row.humidity?.toFixed(1) ?? '—'}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && !isLoading && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-sm"
                      style={{ color: 'var(--text-muted)' }}>
                    Không có dữ liệu trong khoảng thời gian này
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
