/**
 * @nhom     : cuaLot-system / Dashboard / Components
 * @chucnang : SensorCard — hiển thị giá trị cảm biến realtime
 *             Status màu: normal (xanh), warning (vàng), danger (đỏ), offline (xám)
 * @input    : label, value, unit, icon, status, subText
 * @lienquan : dashboard/src/pages/Dashboard.jsx
 * @alias    : sensor, card, temperature, humidity, realtime
 */

import { TrendingUp, TrendingDown, Minus } from 'lucide-react'
import clsx from 'clsx'

// Màu theo status
const STATUS_COLORS = {
  normal:  { text: '#22c55e', bg: 'rgba(34,197,94,0.08)',  border: 'rgba(34,197,94,0.2)' },
  warning: { text: '#f59e0b', bg: 'rgba(245,158,11,0.08)', border: 'rgba(245,158,11,0.2)' },
  danger:  { text: '#ef4444', bg: 'rgba(239,68,68,0.08)',  border: 'rgba(239,68,68,0.2)' },
  offline: { text: '#64748b', bg: 'rgba(100,116,139,0.08)', border: 'rgba(100,116,139,0.2)' },
}

/**
 * Xác định status dựa trên giá trị và ngưỡng
 */
function getStatus(value, min, max, warn) {
  if (value === null || value === undefined) return 'offline'
  if (value < min || value > max) return 'danger'
  if (value < (min + warn) || value > (max - warn)) return 'warning'
  return 'normal'
}

export default function SensorCard({
  label,        // 'Nhiệt độ nước'
  value,        // 27.3
  unit,         // '°C'
  icon,         // Emoji hoặc Lucide icon
  min,          // Giới hạn dưới danger
  max,          // Giới hạn trên danger
  warnBuffer = 3, // Buffer để cảnh báo warning
  trend,        // 'up' | 'down' | null
  subText,      // 'Bể 01 — Cập nhật lúc 08:35'
  isLoading = false,
}) {
  const status = getStatus(value, min, max, warnBuffer)
  const colors = STATUS_COLORS[status]

  const displayValue = value !== null && value !== undefined
    ? (typeof value === 'number' ? value.toFixed(1) : value)
    : '---'

  return (
    <div
      className="card transition-all duration-300"
      style={{ borderColor: colors.border, background: `var(--bg-card)` }}
    >
      {/* Header */}
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-2xl">{icon}</span>
          <span className="text-sm font-medium" style={{ color: 'var(--text-muted)' }}>
            {label}
          </span>
        </div>

        {/* Status badge */}
        <span
          className="shrink-0 rounded-full px-2 py-0.5 text-xs font-medium"
          style={{ color: colors.text, background: colors.bg }}
        >
          {status === 'offline'  ? 'Offline' :
           status === 'danger'   ? 'Nguy hiểm' :
           status === 'warning'  ? 'Cảnh báo' : 'Bình thường'}
        </span>
      </div>

      {/* Value */}
      <div className="mb-2 flex flex-wrap items-end gap-2">
        {isLoading ? (
          <div className="h-9 w-24 rounded-lg animate-pulse"
               style={{ background: 'var(--bg-card-hover)' }} />
        ) : (
          <>
            <span className="sensor-value" style={{ color: colors.text }}>
              {displayValue}
            </span>
            <span className="text-lg pb-0.5" style={{ color: 'var(--text-muted)' }}>
              {unit}
            </span>
          </>
        )}

        {/* Trend indicator */}
        {trend === 'up'   && <TrendingUp  size={18} className="pb-0.5" style={{ color: '#ef4444' }} />}
        {trend === 'down' && <TrendingDown size={18} className="pb-0.5" style={{ color: '#3b82f6' }} />}
        {trend === 'stable' && <Minus size={18} className="pb-0.5" style={{ color: '#64748b' }} />}
      </div>

      {/* Sub text */}
      {subText && (
        <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
          {subText}
        </p>
      )}

      {/* Range indicator bar */}
      {min !== undefined && max !== undefined && value !== null && (
        <div className="mt-3 h-1.5 rounded-full overflow-hidden"
             style={{ background: 'var(--border)' }}>
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{
              width: `${Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100))}%`,
              background: colors.text,
            }}
          />
        </div>
      )}
    </div>
  )
}
