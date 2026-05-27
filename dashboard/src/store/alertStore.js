/**
 * @nhom     : cuaLot-system / Dashboard / Store
 * @chucnang : Zustand store — log cảnh báo realtime
 *             Alert được thêm khi MQTT nhận event bất thường
 * @lienquan : dashboard/src/hooks/useMqtt.js, dashboard/src/pages/Alerts.jsx
 * @alias    : alert, store, zustand, notification
 */

import { create } from 'zustand'

function createAlertId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

export const useAlertStore = create((set, get) => ({
  // ── State ────────────────────────────────────────────────────
  alerts: [],   // [{ id, type, device_id, message, ts, dismissed, dedupe_key }]

  // ── Actions ──────────────────────────────────────────────────

  /**
   * Thêm alert mới
   * @input alert — { type, device_id, message }
   */
  addAlert: (alert) => {
    const dedupeKey = alert.dedupe_key || alert.dedupeKey
    const newAlert = {
      id:        createAlertId(),
      ts:        new Date().toISOString(),
      dismissed: false,
      dedupe_key: dedupeKey,
      ...alert,
    }
    set((state) => ({
      alerts: dedupeKey && state.alerts.some((item) => item.dedupe_key === dedupeKey)
        ? state.alerts
        : [newAlert, ...state.alerts].slice(0, 100), // Giữ tối đa 100 log gần nhất
    }))
  },

  /**
   * Dismiss một alert theo id
   */
  dismissAlert: (id) => {
    set((state) => ({
      alerts: state.alerts.map((a) =>
        a.id === id ? { ...a, dismissed: true } : a
      ),
    }))
  },

  /**
   * Xóa tất cả alerts đã dismissed
   */
  clearDismissed: () => {
    set((state) => ({
      alerts: state.alerts.filter((a) => !a.dismissed),
    }))
  },

  /**
   * Xóa toàn bộ log cảnh báo
   */
  clearAlerts: () => {
    set({ alerts: [] })
  },

  // ── Getters ──────────────────────────────────────────────────
  activeAlerts: () => get().alerts.filter((a) => !a.dismissed),
}))
