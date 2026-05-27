/**
 * @nhom     : cuaLot-system / Dashboard / Components
 * @chucnang : SensorChart — Recharts line chart nhiệt độ + độ ẩm 24h
 * @lienquan : dashboard/src/hooks/useSensor.js
 * @alias    : chart, recharts, history, temperature, line
 */

import {
  LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ResponsiveContainer
} from 'recharts'

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  return (
    <div className="px-3 py-2 rounded-xl text-xs"
         style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
      <p className="mb-1 font-medium" style={{ color: 'var(--text-muted)' }}>
        {label}
      </p>
      {payload.map((p) => (
        <p key={p.name} style={{ color: p.color }}>
          {p.name}: <b>{p.value?.toFixed(1)}</b>
        </p>
      ))}
    </div>
  )
}

export default function SensorChart({ data = [], isLoading }) {
  // Format dữ liệu cho Recharts — dùng native Date để tránh import lỗi
  const chartData = data.map((d) => ({
    ...d,
    time: new Date(d.ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
  }))

  if (isLoading) {
    return (
      <div className="card">
        <div className="h-48 animate-pulse rounded-lg"
             style={{ background: 'var(--bg-card-hover)' }} />
      </div>
    )
  }

  return (
    <div className="card">
      <h3 className="font-semibold text-sm mb-5" style={{ color: 'var(--text-primary)' }}>
        Biểu đồ cảm biến 24 giờ
      </h3>

      {chartData.length === 0 ? (
        <div className="h-48 flex items-center justify-center">
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Chưa có dữ liệu lịch sử
          </p>
        </div>
      ) : (
        <div className="h-60 sm:h-[220px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 5, right: 12, left: -12, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis
                dataKey="time"
                interval="preserveStartEnd"
                minTickGap={24}
                tick={{ fontSize: 11 }}
                stroke="var(--border)"
              />
              <YAxis width={36} tick={{ fontSize: 11 }} stroke="var(--border)" />
              <Tooltip content={<CustomTooltip />} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line
                type="monotone" dataKey="temp_water" name="Nước (°C)"
                stroke="#3b82f6" strokeWidth={2} dot={false} activeDot={{ r: 4 }}
              />
              <Line
                type="monotone" dataKey="temp_air" name="KK (°C)"
                stroke="#f59e0b" strokeWidth={2} dot={false} activeDot={{ r: 4 }}
              />
              <Line
                type="monotone" dataKey="humidity" name="Độ ẩm (%)"
                stroke="#22c55e" strokeWidth={2} dot={false} activeDot={{ r: 4 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}
