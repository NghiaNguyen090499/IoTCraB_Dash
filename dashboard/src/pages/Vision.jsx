/**
 * @nhom     : cuaLot-system / Dashboard / Pages
 * @chucnang : Trang Vision — gallery ảnh phát hiện cua lột
 *             Filter theo kết quả, pagination, confirm/deny
 * @lienquan : dashboard/src/services/api.js
 * @alias    : vision, detection, gallery, camera, page
 */

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Camera, Eye, Check, X, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react'
import { format } from 'date-fns'
import api from '../services/api'
import { useAuth } from '../hooks/useAuth'

const RESULT_FILTERS = [
  { value: '',         label: 'Tất cả' },
  { value: 'molting',  label: '🦀 Cua lột' },
  { value: 'normal',   label: '✅ Bình thường' },
  { value: 'uncertain',label: '❓ Không rõ' },
]

export default function Vision() {
  const [resultFilter, setResultFilter] = useState('')
  const [cameraDeviceId, setCameraDeviceId] = useState(import.meta.env.VITE_CAMERA_DEVICE_ID || 'esp32cam_001')
  const [cameraEnabled, setCameraEnabled] = useState(false)
  const [cameraInterval, setCameraInterval] = useState(30)
  const [cameraFrameSize, setCameraFrameSize] = useState('QVGA')
  const [cameraQuality, setCameraQuality] = useState(35)
  const { isAdmin, isTechnician } = useAuth()
  const queryClient = useQueryClient()

  const { data: events = [], isLoading, refetch } = useQuery({
    queryKey:  ['vision', 'events', resultFilter],
    queryFn:   () =>
      api.get('/vision/events', { params: { result: resultFilter || undefined, limit: 50 } })
         .then((r) => r.data),
    refetchInterval: 30_000,
  })

  const confirmMut = useMutation({
    mutationFn: ({ id, confirmed }) => api.post(`/vision/events/${id}/confirm`, { confirmed }),
    onSuccess:  () => queryClient.invalidateQueries({ queryKey: ['vision', 'events'] }),
  })

  const deleteMut = useMutation({
    mutationFn: (id) => api.delete(`/vision/events/${id}`),
    onSuccess:  () => queryClient.invalidateQueries({ queryKey: ['vision'] }),
  })

  const cameraMut = useMutation({
    mutationFn: (payload) => api.post(`/control/${cameraDeviceId}/camera`, payload),
  })

  const applyCameraConfig = (overrides = {}) => {
    const payload = {
      enabled: cameraEnabled,
      interval_sec: Number(cameraInterval),
      framesize: cameraFrameSize,
      quality: Number(cameraQuality),
      ...overrides,
    }
    cameraMut.mutate(payload)
  }

  const handleDeleteEvent = (event) => {
    const ok = window.confirm('Xóa ảnh này khỏi hệ thống? Thao tác này sẽ xóa cả ảnh gốc, thumbnail và bản ghi phát hiện.')
    if (!ok) return
    deleteMut.mutate(event.id)
  }

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>Camera & AI</h1>
        <button onClick={() => refetch()} className="btn-ghost self-start sm:self-auto">
          <RefreshCw size={14} /> Làm mới
        </button>
      </div>

      {isAdmin && (
        <div className="card">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 font-semibold" style={{ color: 'var(--text-primary)' }}>
                <ShieldCheck size={16} /> Quyền chụp camera
              </div>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                Chỉ admin được bật chụp liên tục hoặc gửi lệnh chụp ngay.
              </p>
            </div>
            <button
              onClick={() => {
                const next = !cameraEnabled
                setCameraEnabled(next)
                applyCameraConfig({ enabled: next, capture_now: false })
              }}
              className={cameraEnabled ? 'btn-primary' : 'btn-ghost'}
            >
              <Camera size={14} /> {cameraEnabled ? 'Đang bật' : 'Đang tắt'}
            </button>
          </div>

          <div className="grid gap-3 md:grid-cols-5">
            <label className="space-y-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              Device ID
              <input
                value={cameraDeviceId}
                onChange={(e) => setCameraDeviceId(e.target.value)}
                className="input"
              />
            </label>
            <label className="space-y-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              Chu kỳ chụp
              <input
                type="number"
                min="5"
                max="3600"
                value={cameraInterval}
                onChange={(e) => setCameraInterval(e.target.value)}
                className="input"
              />
            </label>
            <label className="space-y-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              Khung ảnh
              <select
                value={cameraFrameSize}
                onChange={(e) => setCameraFrameSize(e.target.value)}
                className="input"
              >
                <option value="QQVGA">QQVGA 160x120</option>
                <option value="QVGA">QVGA 320x240</option>
                <option value="CIF">CIF 400x296</option>
                <option value="VGA">VGA 640x480</option>
                <option value="SVGA">SVGA 800x600</option>
                <option value="XGA">XGA 1024x768</option>
              </select>
            </label>
            <label className="space-y-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              JPEG quality
              <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Số thấp nét hơn, file lớn hơn. Nên thử 35 → 25 → 20.
              </span>
              <input
                type="number"
                min="4"
                max="63"
                value={cameraQuality}
                onChange={(e) => setCameraQuality(e.target.value)}
                className="input"
              />
            </label>
            <div className="flex items-end gap-2">
              <button
                onClick={() => applyCameraConfig({ capture_now: false })}
                className="btn-ghost flex-1"
                disabled={cameraMut.isPending}
              >
                Áp dụng
              </button>
              <button
                onClick={() => applyCameraConfig({ capture_now: true })}
                className="btn-primary flex-1"
                disabled={cameraMut.isPending}
              >
                Chụp ngay
              </button>
            </div>
          </div>

          {cameraMut.isError && (
            <p className="mt-3 text-xs" style={{ color: 'var(--accent-red)' }}>
              Không gửi được lệnh camera.
            </p>
          )}
          {cameraMut.isSuccess && (
            <p className="mt-3 text-xs" style={{ color: 'var(--accent-green)' }}>
              Đã gửi lệnh camera qua MQTT.
            </p>
          )}
        </div>
      )}

      {/* Filter */}
      <div className="flex flex-wrap gap-2">
        {RESULT_FILTERS.map((f) => (
          <button
            key={f.value}
            onClick={() => setResultFilter(f.value)}
            className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-all ${
              resultFilter === f.value ? 'btn-primary' : 'btn-ghost'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {deleteMut.isError && (
        <div className="rounded-lg border px-3 py-2 text-sm"
             style={{ color: 'var(--accent-red)', borderColor: 'rgba(239,68,68,0.25)', background: 'rgba(239,68,68,0.08)' }}>
          Không xoá được ảnh. Vui lòng kiểm tra quyền admin hoặc trạng thái Vision Service.
        </div>
      )}

      {/* Gallery */}
      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="aspect-video rounded-xl animate-pulse"
                 style={{ background: 'var(--bg-card-hover)' }} />
          ))}
        </div>
      ) : events.length === 0 ? (
        <div className="card text-center py-16">
          <Eye size={40} className="mx-auto mb-3" style={{ color: 'var(--text-muted)', opacity: 0.3 }} />
          <p style={{ color: 'var(--text-muted)' }}>Không có sự kiện phát hiện nào</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {events.map((event) => (
            <div key={event.id} className="card p-0 overflow-hidden group">
              {/* Thumbnail */}
              <div className="relative aspect-video bg-gray-900">
                {event.thumbnail_url ? (
                  <img src={event.thumbnail_url} alt="Detection"
                       loading="lazy"
                       decoding="async"
                       className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Eye size={30} style={{ color: 'var(--text-muted)', opacity: 0.3 }} />
                  </div>
                )}
                {/* Result badge overlay */}
                <div className="absolute top-2 left-2">
                  <span className={
                    event.result === 'molting'  ? 'badge-red' :
                    event.result === 'normal'   ? 'badge-green' : 'badge-gray'
                  }>
                    {event.result === 'molting'  ? '🦀 Cua lột' :
                     event.result === 'normal'   ? '✅ Bình thường' : '❓ Không rõ'}
                  </span>
                </div>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleDeleteEvent(event)}
                    disabled={deleteMut.isPending && deleteMut.variables === event.id}
                    className="absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-all disabled:opacity-50 sm:opacity-0 sm:group-hover:opacity-100"
                    style={{ background: 'rgba(15,23,42,0.78)', color: 'white', borderColor: 'rgba(255,255,255,0.18)' }}
                    title="Xóa ảnh"
                    aria-label="Xóa ảnh"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>

              {/* Info */}
              <div className="p-3">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <span className="truncate text-xs font-mono" style={{ color: 'var(--text-muted)' }}>
                    {event.device_id}
                  </span>
                  <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {event.confidence ? `${(event.confidence * 100).toFixed(0)}%` : '—'}
                  </span>
                </div>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {format(new Date(event.detected_at), 'HH:mm dd/MM/yyyy')}
                </p>

                {/* Confirm/Deny buttons — technician+ */}
                {isTechnician && event.is_confirmed === null && (
                  <div className="flex gap-2 mt-3">
                    <button
                      onClick={() => confirmMut.mutate({ id: event.id, confirmed: true })}
                      className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs"
                      style={{ background: 'rgba(34,197,94,0.1)', color: 'var(--accent-green)',
                               border: '1px solid rgba(34,197,94,0.2)' }}
                    >
                      <Check size={13} /> Xác nhận
                    </button>
                    <button
                      onClick={() => confirmMut.mutate({ id: event.id, confirmed: false })}
                      className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs"
                      style={{ background: 'rgba(239,68,68,0.1)', color: 'var(--accent-red)',
                               border: '1px solid rgba(239,68,68,0.2)' }}
                    >
                      <X size={13} /> Phủ nhận
                    </button>
                  </div>
                )}

                {event.is_confirmed !== null && (
                  <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                    {event.is_confirmed ? '✅ Đã xác nhận' : '❌ Đã phủ nhận'}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
