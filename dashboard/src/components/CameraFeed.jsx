/**
 * @nhom     : cuaLot-system / Dashboard / Components
 * @chucnang : CameraFeed — hiển thị ảnh camera realtime + detection overlay bbox
 *             Nhận image URL từ Vision Service API
 * @lienquan : dashboard/src/services/api.js
 * @alias    : camera, feed, detection, bbox, yolov8, overlay
 */

import { useState, useEffect } from 'react'
import { Camera, RefreshCw } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import api from '../services/api'

export default function CameraFeed({ deviceId }) {
  const [imgError, setImgError] = useState(false)

  // Lấy event mới nhất từ Vision Service
  const { data: latestEvent, refetch } = useQuery({
    queryKey:       ['vision', 'latest', deviceId],
    queryFn:        () =>
      api.get('/vision/events', { params: { device_id: deviceId, limit: 1 } })
         .then((r) => r.data?.[0] || null),
    refetchInterval: 30_000,   // Refresh mỗi 30 giây (khớp camera interval)
    enabled:        !!deviceId,
  })

  const isMolting   = latestEvent?.result === 'molting'
  const confidence  = latestEvent?.confidence
  const imageUrl    = latestEvent?.thumbnail_url || latestEvent?.image_url

  return (
    <div className="card h-full flex flex-col">
      {/* Header */}
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Camera size={18} style={{ color: 'var(--accent-blue)' }} />
          <span className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>
            Camera Feed
          </span>
          <span className="break-all text-xs" style={{ color: 'var(--text-muted)' }}>{deviceId}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Detection result badge */}
          {latestEvent && (
            <span className={isMolting ? 'badge-red animate-pulse' : 'badge-green'}>
              {isMolting ? '🦀 Cua lột!' : '✅ Bình thường'}
              {confidence && ` (${(confidence * 100).toFixed(0)}%)`}
            </span>
          )}

          <button onClick={() => refetch()}
                  className="p-1.5 rounded-lg hover:bg-white/10 transition-colors"
                  title="Làm mới">
            <RefreshCw size={14} style={{ color: 'var(--text-muted)' }} />
          </button>
        </div>
      </div>

      {/* Image area */}
      <div className="relative min-h-48 flex-1 overflow-hidden rounded-xl"
           style={{ background: 'var(--bg-card-hover)', border: '1px solid var(--border)' }}>
        {imageUrl && !imgError ? (
          <>
            <img
              src={imageUrl}
              alt="Camera feed"
              className="w-full h-full object-cover"
              onError={() => setImgError(true)}
            />

            {/* Detection highlight overlay khi molting */}
            {isMolting && (
              <div className="absolute inset-0 border-4 rounded-xl animate-pulse"
                   style={{ borderColor: 'rgba(239,68,68,0.6)' }} />
            )}

            {/* Timestamp overlay */}
            {latestEvent?.detected_at && (
              <div className="absolute bottom-2 left-2 text-xs px-2 py-0.5 rounded-full"
                   style={{ background: 'rgba(0,0,0,0.6)', color: 'white' }}>
                {new Date(latestEvent.detected_at).toLocaleString('vi-VN')}
              </div>
            )}
          </>
        ) : (
          <div className="flex flex-col items-center justify-center h-full gap-3">
            <Camera size={40} style={{ color: 'var(--text-muted)', opacity: 0.3 }} />
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              {imgError ? 'Không tải được ảnh' : 'Chờ ảnh từ camera...'}
            </p>
          </div>
        )}
      </div>

      {/* Stats footer */}
      {latestEvent && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs"
             style={{ color: 'var(--text-muted)' }}>
          <span>Kết quả: <b style={{ color: 'var(--text-primary)' }}>{latestEvent.result}</b></span>
          <span>Confidence: <b style={{ color: 'var(--text-primary)' }}>
            {confidence ? `${(confidence * 100).toFixed(1)}%` : 'N/A'}
          </b></span>
        </div>
      )}
    </div>
  )
}
