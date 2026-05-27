/**
 * @nhom     : cuaLot-system / Dashboard / Hooks
 * @chucnang : Hook device config — tên thiết bị, vị trí, relay labels, automation
 * @lienquan : dashboard/src/services/api.js, dashboard/src/pages/Devices.jsx
 * @alias    : device-config, relay, automation
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import api from '../services/api'

export function useDeviceConfig(deviceId) {
  return useQuery({
    queryKey: ['device-config', deviceId],
    queryFn: () => api.get(`/control/${deviceId}/config`).then((r) => r.data),
    enabled: Boolean(deviceId),
    staleTime: 30_000,
  })
}

export function useUpdateDeviceConfig(deviceId) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (payload) => api.put(`/control/${deviceId}/config`, payload).then((r) => r.data),
    onSuccess: (data) => {
      queryClient.setQueryData(['device-config', deviceId], data)
      queryClient.invalidateQueries({ queryKey: ['device-config', deviceId] })
    },
  })
}
