/**
 * @nhom     : cuaLot-system / Dashboard / Components
 * @chucnang : AlertBanner — hiển thị cảnh báo cua lột / nhiệt độ bất thường
 * @lienquan : dashboard/src/store/alertStore.js
 * @alias    : alert, banner, notification
 */

import { useEffect } from 'react'
import { X } from 'lucide-react'
import { useAlertStore } from '../store/alertStore'

const ALERT_CONFIG = {
  molting:   { icon: '🦀', label: 'CUA LỘT PHÁT HIỆN', cls: 'alert-molting' },
  temp_high: { icon: '🌡️', label: 'NHIỆT ĐỘ CAO',      cls: 'alert-warning' },
  temp_low:  { icon: '❄️', label: 'NHIỆT ĐỘ THẤP',      cls: 'alert-warning' },
  water_low: { icon: '💧', label: 'MỰC NƯỚC THẤP',      cls: 'alert-warning' },
  device_offline: { icon: '⚠️', label: 'THIẾT BỊ OFFLINE', cls: 'alert-warning' },
  device_online: { icon: '✅', label: 'THIẾT BỊ ONLINE', cls: 'alert-success' },
  automation_water_fill_on:  { icon: '💧', label: 'ĐANG BƠM TỰ ĐỘNG', cls: 'alert-info' },
  automation_water_fill_off: { icon: '💧', label: 'BƠM TỰ ĐỘNG ĐÃ TẮT', cls: 'alert-success' },
  automation_cooling_fan_on:  { icon: '🌀', label: 'QUẠT TỰ ĐỘNG ĐANG CHẠY', cls: 'alert-info' },
  automation_cooling_fan_off: { icon: '🌀', label: 'QUẠT TỰ ĐỘNG ĐÃ TẮT', cls: 'alert-success' },
  config_saved: { icon: '✅', label: 'ĐÃ LƯU CẤU HÌNH', cls: 'alert-success' },
  config_error: { icon: '⚠️', label: 'LỖI CẤU HÌNH', cls: 'alert-warning' },
  default:   { icon: '⚠️', label: 'CẢNH BÁO',            cls: 'alert-warning' },
}

export default function AlertBanner({ alert }) {
  const dismissAlert = useAlertStore((s) => s.dismissAlert)
  const config = ALERT_CONFIG[alert.type] || ALERT_CONFIG.default

  useEffect(() => {
    const timer = setTimeout(() => dismissAlert(alert.id), 30_000)
    return () => clearTimeout(timer)
  }, [alert.id])

  return (
    <div className={config.cls}>
      <span className="text-xl">{config.icon}</span>
      <div className="min-w-[180px] flex-1">
        <p className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>
          {config.label}
          <span className="ml-2 font-normal text-xs" style={{ color: 'var(--text-muted)' }}>
            {alert.device_id}
          </span>
        </p>
        <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{alert.message}</p>
      </div>
      <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
        {new Date(alert.ts).toLocaleTimeString('vi-VN')}
      </span>
      <button onClick={() => dismissAlert(alert.id)}
              className="p-1 rounded-lg hover:bg-white/10 transition-colors">
        <X size={15} style={{ color: 'var(--text-muted)' }} />
      </button>
    </div>
  )
}
