/**
 * @nhom     : cuaLot-system / Dashboard / Pages
 * @chucnang : Trang xử lý OAuth2 callback từ Google
 *             1. Google redirect về đây với ?code=xxx
 *             2. Trang này lấy code, POST lên backend /api/v1/auth/callback
 *             3. Backend trả JWT → lưu vào store → redirect /dashboard
 * @lienquan : dashboard/src/hooks/useAuth.js, dashboard/src/store/authStore.js
 * @alias    : callback, oauth2, google, redirect
 */

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { Loader2 } from 'lucide-react'

const handledCodes = new Set()

export default function AuthCallback() {
  const navigate         = useNavigate()
  const { loginWithGoogle } = useAuth()
  const [error, setError] = useState(null)

  useEffect(() => {
    const handleCallback = async () => {
      // Lấy authorization code từ URL query params
      const params = new URLSearchParams(window.location.search)
      const code   = params.get('code')
      const errParam = params.get('error')

      // Google từ chối (user bấm Cancel)
      if (errParam) {
        navigate('/login', { replace: true })
        return
      }

      if (!code) {
        setError('Không tìm thấy authorization code.')
        return
      }

      // React StrictMode ở dev có thể chạy effect hai lần; Google code chỉ đổi token được một lần.
      if (handledCodes.has(code)) return
      handledCodes.add(code)

      // Đổi code lấy JWT từ backend
      const result = await loginWithGoogle(code)

      if (result.success) {
        navigate('/dashboard', { replace: true })
      } else {
        setError(result.error || 'Đăng nhập thất bại. Vui lòng thử lại.')
      }
    }

    handleCallback()
  }, []) // eslint-disable-line

  // ── Giao diện loading / error ─────────────────────────────────
  return (
    <div
      className="min-h-screen flex items-center justify-center"
      style={{ background: 'radial-gradient(ellipse at top, #1a1d27 0%, #0f1117 60%)' }}
    >
      <div className="text-center">
        {error ? (
          <>
            <p className="text-red-400 mb-4">{error}</p>
            <button
              onClick={() => navigate('/login', { replace: true })}
              className="text-sm px-4 py-2 rounded-lg"
              style={{ background: 'rgba(59,130,246,0.1)', color: '#3b82f6',
                       border: '1px solid rgba(59,130,246,0.2)' }}
            >
              Quay lại đăng nhập
            </button>
          </>
        ) : (
          <>
            <Loader2 size={40} className="animate-spin mx-auto mb-4" style={{ color: '#3b82f6' }} />
            <p style={{ color: 'var(--text-muted)' }}>Đang xác thực với Google...</p>
          </>
        )}
      </div>
    </div>
  )
}
