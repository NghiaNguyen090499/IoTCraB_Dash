/**
 * @nhom     : cuaLot-system / Dashboard
 * @chucnang : Root App component — routing theo role RBAC
 *             - Route guard: redirect về /login nếu chưa auth
 *             - Layout: sidebar + header + main content
 * @lienquan : dashboard/src/pages/*, dashboard/src/hooks/useAuth.js
 * @alias    : app, router, routes, layout
 */

import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useEffect } from 'react'
import { useAuthStore } from './store/authStore'
import api from './services/api'
import Layout from './components/Layout'
import Login from './pages/Login'
import AuthCallback from './pages/AuthCallback'
import Dashboard from './pages/Dashboard'
import History from './pages/History'
import Devices from './pages/Devices'
import Vision from './pages/Vision'
import Alerts from './pages/Alerts'
import Users from './pages/Users'
import Security from './pages/Security'

const ROUTER_FUTURE_FLAGS = {
  v7_startTransition: true,
  v7_relativeSplatPath: true,
}

/**
 * Khôi phục access token trong memory bằng refresh token httpOnly cookie.
 */
function AuthBootstrap({ children }) {
  const { user, token, setAuth, clearAuth, setAuthChecked } = useAuthStore()

  useEffect(() => {
    let cancelled = false

    async function refreshSession() {
      if (token) {
        setAuthChecked(true)
        return
      }

      const path = window.location.pathname
      const isPublicAuthPage = path === '/login' || path.startsWith('/auth/callback')
      if (isPublicAuthPage && !user) {
        setAuthChecked(true)
        return
      }

      try {
        const resp = await api.post('/auth/refresh')
        if (!cancelled) setAuth(resp.data)
      } catch {
        if (!cancelled) clearAuth()
      } finally {
        if (!cancelled) setAuthChecked(true)
      }
    }

    refreshSession()
    return () => {
      cancelled = true
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return children
}

/**
 * Route guard — redirect về /login nếu chưa đăng nhập
 */
function PrivateRoute({ children, requiredRole }) {
  const { user, token, authChecked } = useAuthStore()

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center" style={{ color: 'var(--text-muted)' }}>
        Đang kiểm tra phiên đăng nhập...
      </div>
    )
  }

  if (!token || !user) {
    return <Navigate to="/login" replace />
  }

  // Kiểm tra role nếu cần
  if (requiredRole && !requiredRole.includes(user.role)) {
    return <Navigate to="/dashboard" replace />
  }

  return children
}

export default function App() {
  return (
    <AuthBootstrap>
      <BrowserRouter future={ROUTER_FUTURE_FLAGS}>
        <Routes>
          {/* Public routes */}
          <Route path="/login"         element={<Login />} />
          <Route path="/auth/callback" element={<AuthCallback />} />

          {/* Protected routes — trong Layout (sidebar + header) */}
          <Route
            path="/"
            element={
              <PrivateRoute>
                <Layout />
              </PrivateRoute>
            }
          >
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="history"   element={<History />} />
            <Route path="devices"   element={<Devices />} />
            <Route path="vision"    element={<Vision />} />
            <Route path="alerts"    element={<Alerts />} />

            {/* Admin only */}
            <Route
              path="users"
              element={
                <PrivateRoute requiredRole={['admin']}>
                  <Users />
                </PrivateRoute>
              }
            />
            <Route
              path="security"
              element={
                <PrivateRoute>
                  <Security />
                </PrivateRoute>
              }
            />
          </Route>

          {/* Fallback */}
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthBootstrap>
  )
}
