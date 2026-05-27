/**
 * @nhom     : cuaLot-system / Dashboard / Pages
 * @chucnang : Trang Login — Google Sign-in, Demo Mode chỉ bật khi cấu hình dev cho phép
 * @lienquan : dashboard/src/hooks/useAuth.js, dashboard/src/App.jsx
 * @alias    : login, google, oauth2, signin, demo, page
 */

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuthStore } from '../store/authStore'
import { Loader2, FlaskConical } from 'lucide-react'

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || ''
const HAS_GOOGLE = GOOGLE_CLIENT_ID && GOOGLE_CLIENT_ID !== 'YOUR_GOOGLE_CLIENT_ID_HERE'
const ENABLE_DEMO_MODE = import.meta.env.VITE_ENABLE_DEMO_MODE === 'true'

// Demo users để test UI
const DEMO_USERS = [
  { role: 'admin',       label: 'Admin',       email: 'admin@demo.local',       full_name: 'Admin Demo',       avatar_url: null },
  { role: 'technician',  label: 'Kỹ thuật viên', email: 'tech@demo.local',      full_name: 'Tech Demo',        avatar_url: null },
  { role: 'viewer',      label: 'Viewer',       email: 'viewer@demo.local',      full_name: 'Viewer Demo',      avatar_url: null },
]

function GoogleLoginButton({ onClick, isLoading }) {
  return (
    <button
      onClick={onClick}
      disabled={isLoading}
      className="w-full flex items-center justify-center gap-3 px-5 py-3 rounded-xl
                 font-medium transition-all duration-200 hover:scale-[1.02] active:scale-[0.98]"
      style={{ background: 'white', color: '#1a1d27', boxShadow: '0 4px 20px rgba(0,0,0,0.3)' }}
    >
      {isLoading ? (
        <Loader2 size={20} className="animate-spin" />
      ) : (
        <svg width="20" height="20" viewBox="0 0 48 48">
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
        </svg>
      )}
      <span>{isLoading ? 'Đang đăng nhập...' : 'Đăng nhập với Google'}</span>
    </button>
  )
}

export default function Login() {
  const navigate  = useNavigate()
  const setAuth   = useAuthStore((s) => s.setAuth)
  const user      = useAuthStore((s) => s.user)
  const token     = useAuthStore((s) => s.token)
  const [isLoading, setIsLoading] = useState(false)
  const [showDemo, setShowDemo]   = useState(false)

  // Nếu đã đăng nhập → redirect
  useEffect(() => {
    if (user && token) navigate('/dashboard', { replace: true })
  }, [user, token])

  // ── Demo login — bypass Google OAuth ─────────────────────────
  const loginDemo = (demoUser) => {
    setIsLoading(true)
    setTimeout(() => {
      setAuth({
        access_token:  'demo_token_' + demoUser.role,
        user: {
          id:         'demo-' + demoUser.role,
          email:      demoUser.email,
          full_name:  demoUser.full_name,
          avatar_url: demoUser.avatar_url,
          role:       demoUser.role,
          is_active:  true,
          created_at: new Date().toISOString(),
          last_login: new Date().toISOString(),
        },
      })
      navigate('/dashboard', { replace: true })
    }, 800)
  }

  // ── Google OAuth — gọi backend lấy URL rồi redirect ──────────
  const handleGoogleLogin = async () => {
    if (!HAS_GOOGLE) {
      if (ENABLE_DEMO_MODE) {
        setShowDemo(true)
        return
      }
      alert('Chưa cấu hình Google Client ID. Hãy cấu hình VITE_GOOGLE_CLIENT_ID để đăng nhập hệ thống thực.')
      return
    }
    try {
      setIsLoading(true)
      const API = import.meta.env.VITE_API_BASE_URL || 'http://localhost/api/v1'
      const res  = await fetch(`${API}/auth/google/url`)
      const data = await res.json()
      // Redirect trình duyệt đến Google OAuth URL
      window.location.href = data.auth_url
    } catch (err) {
      console.error('[Login] Lỗi lấy Google URL:', err)
      setIsLoading(false)
      alert('Không kết nối được backend. Kiểm tra lại hệ thống.')
    }
  }

  return (
    <div
      className="min-h-screen flex items-center justify-center p-4"
      style={{ background: 'radial-gradient(ellipse at top, #1a1d27 0%, #0f1117 60%)' }}
    >
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="w-20 h-20 mx-auto rounded-3xl flex items-center justify-center text-5xl mb-4 shadow-2xl"
               style={{ background: 'linear-gradient(135deg, #1e40af, #3b82f6)' }}>
            🦀
          </div>
          <h1 className="text-2xl font-bold mb-1" style={{ color: 'var(--text-primary)' }}>
            cuaLot IoT
          </h1>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Hệ thống Giám sát & Điều khiển Trại Nuôi Cua Lột
          </p>
        </div>

        {/* Card */}
        <div className="card p-8 shadow-2xl"
             style={{ background: 'rgba(26,29,39,0.85)', backdropFilter: 'blur(20px)',
                      border: '1px solid var(--border-light)' }}>

          {!showDemo ? (
            <>
              <h2 className="font-semibold text-center mb-2" style={{ color: 'var(--text-primary)' }}>
                Đăng nhập
              </h2>
              <p className="text-sm text-center mb-6" style={{ color: 'var(--text-muted)' }}>
                Dùng tài khoản Google được cấp phép
              </p>

              <GoogleLoginButton onClick={handleGoogleLogin} isLoading={isLoading} />

              {ENABLE_DEMO_MODE && (
                <div className="mt-4 pt-4 border-t text-center" style={{ borderColor: 'var(--border)' }}>
                  <button
                    onClick={() => setShowDemo(true)}
                    className="flex items-center gap-2 mx-auto text-xs px-3 py-1.5 rounded-lg transition-colors"
                    style={{ color: 'var(--accent-blue)', background: 'rgba(59,130,246,0.08)',
                             border: '1px solid rgba(59,130,246,0.2)' }}
                  >
                    <FlaskConical size={13} />
                    Chế độ Demo (dev)
                  </button>
                </div>
              )}

              {!HAS_GOOGLE && (
                <p className="text-xs text-center mt-3" style={{ color: 'var(--accent-amber)' }}>
                  Chưa cấu hình Google Client ID cho đăng nhập thật
                </p>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 mb-4">
                <button onClick={() => setShowDemo(false)}
                        className="text-xs" style={{ color: 'var(--text-muted)' }}>← Quay lại</button>
                <h2 className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>
                  🧪 Demo Mode — Chọn role
                </h2>
              </div>

              <div className="space-y-2">
                {DEMO_USERS.map((u) => (
                  <button
                    key={u.role}
                    onClick={() => loginDemo(u)}
                    disabled={isLoading}
                    className="w-full flex items-center justify-between px-4 py-3 rounded-xl
                               transition-all hover:scale-[1.01] disabled:opacity-50"
                    style={{ background: 'var(--bg-card-hover)', border: '1px solid var(--border)' }}
                  >
                    <div className="text-left">
                      <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                        {u.full_name}
                      </p>
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{u.email}</p>
                    </div>
                    <span className={
                      u.role === 'admin'       ? 'badge-red' :
                      u.role === 'technician'  ? 'badge-blue' : 'badge-gray'
                    }>
                      {u.label}
                    </span>
                  </button>
                ))}
              </div>

              <p className="text-xs text-center mt-4" style={{ color: 'var(--text-muted)' }}>
                Demo mode — không kết nối backend thực
              </p>
            </>
          )}
        </div>

        <p className="text-center text-xs mt-4" style={{ color: 'var(--text-muted)' }}>
          cuaLot IoT v1.0 — Phase 1
        </p>
      </div>
    </div>
  )
}
