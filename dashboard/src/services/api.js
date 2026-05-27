/**
 * @nhom     : cuaLot-system / Dashboard / Services
 * @chucnang : Axios instance với interceptors
 *             - Tự động gắn Authorization header
 *             - Auto refresh token khi nhận 401
 *             - Redirect về /login khi refresh thất bại
 * @lienquan : dashboard/src/store/authStore.js
 * @alias    : api, axios, http, interceptor, service
 */

import axios from 'axios'
import { useAuthStore } from '../store/authStore'

// Base URL từ env hoặc mặc định
const BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1'

// Tạo axios instance
const api = axios.create({
  baseURL: BASE_URL,
  timeout: 15000,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
})

// ── Request Interceptor — gắn Bearer token ───────────────────
api.interceptors.request.use(
  (config) => {
    const token = useAuthStore.getState().token
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
    return config
  },
  (error) => Promise.reject(error)
)

// ── Response Interceptor — auto refresh token ────────────────
let isRefreshing = false
let failedQueue  = []

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => {
    if (error) prom.reject(error)
    else prom.resolve(token)
  })
  failedQueue = []
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config
    const currentToken = useAuthStore.getState().token
    const requestUrl = originalRequest?.url || ''

    // Demo/dev tokens are frontend-only. Do not call refresh or clear auth
    // when a real backend rejects them; pages can decide their local fallback.
    if (currentToken?.startsWith('demo_token_')) {
      return Promise.reject(error)
    }

    if (requestUrl.includes('/auth/refresh')) {
      return Promise.reject(error)
    }

    // Chỉ xử lý 401 và chưa retry
    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true

      if (isRefreshing) {
        // Chờ refresh xong rồi retry
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject })
        })
          .then((token) => {
            originalRequest.headers.Authorization = `Bearer ${token}`
            return api(originalRequest)
          })
          .catch((err) => Promise.reject(err))
      }

      isRefreshing = true

      try {
        const resp = await axios.post(`${BASE_URL}/auth/refresh`, {}, { withCredentials: true })
        const newToken = resp.data.access_token
        useAuthStore.getState().setAuth(resp.data)
        processQueue(null, newToken)

        originalRequest.headers.Authorization = `Bearer ${newToken}`
        return api(originalRequest)
      } catch (refreshError) {
        processQueue(refreshError, null)
        useAuthStore.getState().clearAuth()
        window.location.href = '/login'
        return Promise.reject(refreshError)
      } finally {
        isRefreshing = false
      }
    }

    return Promise.reject(error)
  }
)

export default api
