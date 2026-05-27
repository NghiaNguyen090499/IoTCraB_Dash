/**
 * @nhom     : cuaLot-system / Dashboard / Components
 * @chucnang : WaterLevelGauge — hiển thị mức nước realtime dạng bể Min/Max
 * @lienquan : dashboard/src/pages/Dashboard.jsx, dashboard/src/hooks/useMqtt.js
 */

import { Droplets } from 'lucide-react'

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function getLevelStatus(percent) {
  if (percent === null || percent === undefined) return 'offline'
  if (percent <= 20) return 'low'
  if (percent >= 85) return 'high'
  return 'normal'
}

const STATUS = {
  offline: { label: 'Offline', color: '#64748b', bg: 'rgba(100,116,139,0.08)' },
  low:     { label: 'Mực thấp', color: '#f59e0b', bg: 'rgba(245,158,11,0.08)' },
  normal:  { label: 'Ổn định',  color: '#22c55e', bg: 'rgba(34,197,94,0.08)' },
  high:    { label: 'Gần đầy',  color: '#3b82f6', bg: 'rgba(59,130,246,0.08)' },
}

export default function WaterLevelGauge({ percent, raw }) {
  const hasValue = percent !== null && percent !== undefined
  const safePercent = hasValue ? clamp(Number(percent), 0, 100) : 0
  const status = STATUS[getLevelStatus(percent)]

  return (
    <div className="card min-h-[196px]">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Droplets size={22} style={{ color: '#38bdf8' }} />
          <span className="text-sm font-medium" style={{ color: 'var(--text-muted)' }}>
            Mực nước
          </span>
        </div>
        <span
          className="shrink-0 rounded-full px-2 py-0.5 text-xs font-medium"
          style={{ color: status.color, background: status.bg }}
        >
          {status.label}
        </span>
      </div>

      <div className="flex flex-col items-center justify-between gap-4 min-[380px]:flex-row">
        <div className="relative h-32 w-28 shrink-0">
          <div
            className="absolute inset-x-1 top-0 h-4 rounded-[50%] border-2"
            style={{ borderColor: 'rgba(125,211,252,0.75)' }}
          />
          <div
            className="absolute inset-x-1 top-2 bottom-2 overflow-hidden border-x-2 border-b-2"
            style={{
              borderColor: 'rgba(125,211,252,0.55)',
              background: 'rgba(8,47,73,0.45)',
              borderBottomLeftRadius: 18,
              borderBottomRightRadius: 18,
            }}
          >
            <div
              className="absolute inset-x-0 bottom-0 transition-all duration-700"
              style={{
                height: `${safePercent}%`,
                background: 'linear-gradient(180deg, #22d3ee 0%, #0ea5e9 55%, #0369a1 100%)',
              }}
            >
              <div
                className="absolute -top-2 left-[-10%] h-4 w-[120%] rounded-[50%]"
                style={{ background: 'rgba(103,232,249,0.8)' }}
              />
            </div>
          </div>
          <div
            className="absolute inset-x-0 bottom-0 h-5 rounded-[50%]"
            style={{ background: 'rgba(14,165,233,0.28)' }}
          />
        </div>

        <div className="flex w-full flex-1 items-center justify-center gap-3 min-[380px]:justify-start">
          <div className="relative h-28 w-2 rounded-full overflow-hidden" style={{ background: 'var(--border)' }}>
            <div
              className="absolute inset-x-0 bottom-0 rounded-full transition-all duration-700"
              style={{
                height: `${safePercent}%`,
                background: 'linear-gradient(0deg, #22c55e 0%, #f59e0b 58%, #ef4444 100%)',
              }}
            />
          </div>
          <div className="min-w-0">
            <div className="sensor-value text-2xl" style={{ color: status.color }}>
              {hasValue ? Math.round(safePercent) : '--'}%
            </div>
            <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              Max
            </div>
            <div className="mt-8 text-xs" style={{ color: 'var(--text-muted)' }}>
              Min
            </div>
            <div className="mt-2 truncate font-mono text-xs" style={{ color: 'var(--text-muted)' }}>
              raw: {raw ?? '---'}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
