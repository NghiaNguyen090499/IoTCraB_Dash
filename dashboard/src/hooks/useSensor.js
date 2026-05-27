/**
 * @nhom     : cuaLot-system / Dashboard / Hooks
 * @chucnang : Hook sensor — React Query để fetch lịch sử cảm biến từ REST API
 * @lienquan : dashboard/src/services/api.js
 * @alias    : sensor, hook, query, history, rest
 */

import { useQuery } from '@tanstack/react-query'
import api from '../services/api'

/**
 * Lấy dữ liệu cảm biến mới nhất
 * @input deviceId (str) — ID device
 */
export function useSensorLatest(deviceId) {
  return useQuery({
    queryKey:  ['sensor', 'latest', deviceId],
    queryFn:   () => api.get(`/sensors/${deviceId}/latest`).then((r) => r.data),
    refetchInterval: 15000,  // Tự refresh mỗi 15 giây (backup cho MQTT)
    enabled:   !!deviceId,
  })
}

/**
 * Lấy lịch sử cảm biến theo khoảng thời gian
 * @input deviceId (str)
 * @input fromTime (str) — ISO8601
 * @input toTime   (str) — ISO8601
 * @input interval (str) — '1m' | '5m' | '1h'
 */
export function useSensorHistory(deviceId, fromTime, toTime, interval = '5m') {
  return useQuery({
    queryKey:  ['sensor', 'history', deviceId, fromTime, toTime, interval],
    queryFn:   () =>
      api.get(`/sensors/${deviceId}/history`, {
        params: { from: fromTime, to: toTime, interval },
      }).then((r) => r.data),
    enabled: !!deviceId && !!fromTime && !!toTime,
    staleTime: 60_000,  // Cache 1 phút
  })
}

/**
 * Lấy danh sách devices
 */
export function useDevices() {
  return useQuery({
    queryKey:  ['sensors', 'devices'],
    queryFn:   () => api.get('/sensors/devices').then((r) => r.data.devices),
    refetchInterval: 30_000,
  })
}
