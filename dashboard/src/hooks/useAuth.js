/**
 * @nhom     : cuaLot-system / Dashboard / Hooks
 * @chucnang : Hook auth — quản lý đăng nhập Google OAuth2, refresh token
 * @lienquan : dashboard/src/store/authStore.js, dashboard/src/services/api.js
 * @alias    : auth, hook, google, oauth2, login
 */

import { useEffect } from 'react'
import { useAuthStore } from '../store/authStore'
import api from '../services/api'

export function useAuth() {
  const store = useAuthStore()

  // Khôi phục session từ sessionStorage khi reload
  useEffect(() => {
    store.restoreSession()
  }, [])

  /**
   * Xử lý sau khi Google OAuth trả về authorization code
   * @input code (str) — authorization code từ Google
   */
  const loginWithGoogle = async (code) => {
    store.setLoading(true)
    try {
      const resp = await api.post('/auth/callback', { code })
      store.setAuth(resp.data)
      return { success: true }
    } catch (err) {
      return { success: false, error: err.response?.data?.detail || 'Đăng nhập thất bại' }
    } finally {
      store.setLoading(false)
    }
  }

  const logout = async () => {
    try {
      await api.post('/auth/logout')
    } catch {}
    store.clearAuth()
    window.location.href = '/login'
  }

  return {
    user:         store.user,
    token:        store.token,
    isLoading:    store.isLoading,
    isAdmin:      store.isAdmin(),
    isTechnician: store.isTechnician(),
    canControl:   store.canControl(),
    loginWithGoogle,
    logout,
  }
}
