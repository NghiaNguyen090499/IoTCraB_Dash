/**
 * @nhom     : cuaLot-system / Dashboard / Store
 * @chucnang : Zustand store — trạng thái xác thực (user, token, role)
 *             Access token chỉ giữ trong memory; user metadata lưu sessionStorage
 * @lienquan : dashboard/src/hooks/useAuth.js, dashboard/src/services/api.js
 * @alias    : auth, store, zustand, token, user, role
 */

import { create } from 'zustand'

const AUTH_STORAGE_KEY = 'cuaLot_user'

function loadStoredAuth() {
  const stored = sessionStorage.getItem(AUTH_STORAGE_KEY)
  if (!stored) return { user: null, token: null }

  try {
    const parsed = JSON.parse(stored)
    return {
      user: parsed.user ?? parsed ?? null,
      token: null,
    }
  } catch {
    sessionStorage.removeItem(AUTH_STORAGE_KEY)
    return { user: null, token: null }
  }
}

function saveStoredUser(user) {
  if (user) sessionStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({ user }))
}

const initialAuth = loadStoredAuth()

export const useAuthStore = create((set, get) => ({
  // ── State ────────────────────────────────────────────────────
  user:          initialAuth.user,          // { id, email, full_name, avatar_url, role }
  token:         null,                      // access_token chỉ giữ trong memory
  isLoading:     false,
  authChecked:   false,

  // ── Actions ──────────────────────────────────────────────────

  /**
   * Đặt thông tin sau khi đăng nhập thành công
   * @input loginData — { access_token, user }
   */
  setAuth: (loginData) => {
    set({
      token:       loginData.access_token,
      user:        loginData.user,
      authChecked: true,
    })
    saveStoredUser(loginData.user)
  },

  /**
   * Cập nhật access_token sau khi refresh
   * @input newToken (str) — token mới
   */
  setToken: (newToken) => {
    set({ token: newToken })
  },

  /**
   * Xóa auth state — đăng xuất
   */
  clearAuth: () => {
    set({ user: null, token: null, authChecked: true })
    sessionStorage.removeItem(AUTH_STORAGE_KEY)
  },

  /**
   * Khôi phục metadata user từ sessionStorage khi reload trang
   */
  restoreSession: () => {
    const auth = loadStoredAuth()
    if (auth.user) {
      set({ user: auth.user })
    }
  },

  setLoading: (v) => set({ isLoading: v }),
  setAuthChecked: (v) => set({ authChecked: v }),

  // ── Getters ──────────────────────────────────────────────────
  isAdmin:      () => get().user?.role === 'admin',
  isTechnician: () => ['admin', 'technician'].includes(get().user?.role),
  canControl:   () => ['admin', 'technician'].includes(get().user?.role),
}))
