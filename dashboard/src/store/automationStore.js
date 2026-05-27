/**
 * @nhom     : cuaLot-system / Dashboard / Store
 * @chucnang : Zustand store — trạng thái rule tự động theo thiết bị
 * @lienquan : dashboard/src/hooks/useMqtt.js, dashboard/src/pages/Dashboard.jsx
 * @alias    : automation, pump, fan, status
 */

import { create } from 'zustand'

export const useAutomationStore = create((set) => ({
  statuses: {},

  updateAutomationStatus: (deviceId, event) => {
    const ruleName = event.rule_name || event.rule
    if (!deviceId || !ruleName) return

    set((state) => ({
      statuses: {
        ...state.statuses,
        [deviceId]: {
          ...(state.statuses[deviceId] || {}),
          [ruleName]: {
            ...event,
            device_id: deviceId,
            updated_at: new Date().toISOString(),
          },
        },
      },
    }))
  },
}))
