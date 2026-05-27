/**
 * @nhom     : cuaLot-system / Dashboard / Components
 * @chucnang : Layout chính — Sidebar + Header + Outlet (nội dung trang)
 *             Sidebar ẩn menu theo RBAC
 * @lienquan : dashboard/src/App.jsx, dashboard/src/store/authStore.js
 * @alias    : layout, sidebar, header, navigation
 */

import { Outlet, NavLink, useLocation } from 'react-router-dom'
import {
  LayoutDashboard, History, Cpu, Eye,
  Users, LogOut, ShieldCheck, AlertTriangle
} from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { useMqttAlerts, useMqttAutomationEvents, useMqttStatus } from '../hooks/useMqtt'
import { useAlertStore } from '../store/alertStore'
import AlertBanner from './AlertBanner'

const NAV_ITEMS = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Tổng quan' },
  { to: '/history',   icon: History,         label: 'Lịch sử' },
  { to: '/devices',   icon: Cpu,             label: 'Thiết bị' },
  { to: '/vision',    icon: Eye,             label: 'Camera & AI' },
  { to: '/alerts',    icon: AlertTriangle,   label: 'Cảnh báo' },
  { to: '/users',     icon: Users,           label: 'Người dùng', adminOnly: true },
  { to: '/security',  icon: ShieldCheck,     label: 'Bảo mật' },
]

// Biểu tượng MQTT status
function MqttIndicator({ status }) {
  if (status === 'connected')    return <span className="mqtt-dot-online" title="MQTT kết nối" />
  if (status === 'reconnecting') return <span className="mqtt-dot-reconnecting" title="Đang kết nối lại" />
  return <span className="mqtt-dot-offline" title="MQTT ngắt kết nối" />
}

// Label MQTT status
const MQTT_LABELS = {
  connected:    'Realtime',
  reconnecting: 'Đang kết nối...',
  disconnected: 'Mất kết nối',
}

export default function Layout() {
  const { user, isAdmin, logout } = useAuth()
  const mqttStatus = useMqttStatus()
  const location = useLocation()
  const activeAlerts = useAlertStore((s) => s.alerts.filter((alert) => !alert.dismissed).slice(0, 3))
  useMqttAlerts()
  useMqttAutomationEvents()

  const visibleNav = NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin)
  const currentPage = visibleNav.find((item) => location.pathname.startsWith(item.to))?.label || 'cuaLot IoT'

  return (
    <div className="flex h-[100dvh] overflow-hidden" style={{ background: 'var(--bg-primary)' }}>

      {/* ── Sidebar ──────────────────────────────────────────── */}
      <aside
        className="hidden w-60 flex-shrink-0 flex-col py-5 px-3 border-r md:flex"
        style={{ background: 'var(--bg-sidebar)', borderColor: 'var(--border)' }}
      >
        {/* Logo */}
        <div className="flex items-center gap-3 px-3 mb-8">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center text-xl"
               style={{ background: 'var(--accent-blue)' }}>
            🦀
          </div>
          <div>
            <p className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>
              cuaLot IoT
            </p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Hệ thống giám sát
            </p>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1">
          {visibleNav.map(({ to, icon: Icon, label }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `nav-item ${isActive ? 'active' : ''}`
              }
            >
              <Icon size={18} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        {/* MQTT Status */}
        <div className="px-3 py-2 rounded-lg mb-3"
             style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
          <div className="flex items-center gap-2">
            <MqttIndicator status={mqttStatus} />
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {MQTT_LABELS[mqttStatus] || 'Không rõ'}
            </span>
          </div>
        </div>

        {/* User info + Logout */}
        <div className="border-t pt-4" style={{ borderColor: 'var(--border)' }}>
          <div className="flex items-center gap-3 px-2 mb-3">
            {user?.avatar_url ? (
              <img src={user.avatar_url} alt={user.full_name}
                   className="w-8 h-8 rounded-full object-cover" />
            ) : (
              <div className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-semibold"
                   style={{ background: 'var(--accent-blue)' }}>
                {user?.full_name?.[0] || 'U'}
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                {user?.full_name || user?.email}
              </p>
              <div className="flex items-center gap-1">
                <ShieldCheck size={11} style={{ color: 'var(--accent-blue)' }} />
                <span className="text-xs capitalize" style={{ color: 'var(--accent-blue)' }}>
                  {user?.role}
                </span>
              </div>
            </div>
          </div>

          <button onClick={logout}
                  className="nav-item w-full hover:text-red-400 hover:bg-red-500/10">
            <LogOut size={16} />
            <span>Đăng xuất</span>
          </button>
        </div>
      </aside>

      {/* ── Main Area ────────────────────────────────────────── */}
      <div className="min-w-0 flex-1 flex flex-col overflow-hidden">
        {/* Mobile header */}
        <header
          className="flex items-center justify-between gap-3 border-b px-4 py-3 md:hidden"
          style={{ background: 'var(--bg-sidebar)', borderColor: 'var(--border)' }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xl"
              style={{ background: 'var(--accent-blue)' }}
            >
              🦀
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                {currentPage}
              </p>
              <p className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                {user?.full_name || user?.email || 'cuaLot IoT'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div
              className="flex items-center gap-1.5 rounded-lg px-2 py-1"
              style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
            >
              <MqttIndicator status={mqttStatus} />
              <span className="hidden text-[11px] min-[380px]:inline" style={{ color: 'var(--text-muted)' }}>
                {MQTT_LABELS[mqttStatus] || 'Không rõ'}
              </span>
            </div>
            <button
              onClick={logout}
              className="rounded-lg p-2 transition-colors hover:bg-white/10"
              title="Đăng xuất"
            >
              <LogOut size={17} style={{ color: 'var(--text-muted)' }} />
            </button>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-y-auto p-4 pb-24 sm:p-5 sm:pb-24 md:p-6">
          {activeAlerts.length > 0 && (
            <div className="mb-5 space-y-2">
              {activeAlerts.map((alert) => (
                <AlertBanner key={alert.id} alert={alert} />
              ))}
            </div>
          )}
          <Outlet />
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t px-2 pt-2 md:hidden"
        style={{
          background: 'rgba(18, 21, 31, 0.96)',
          borderColor: 'var(--border)',
          paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))',
        }}
      >
        <div className="flex gap-1 overflow-x-auto">
          {visibleNav.map(({ to, icon: Icon, label }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex min-w-[72px] flex-col items-center gap-1 rounded-lg px-2 py-2 text-[11px] font-medium transition-colors ${
                  isActive ? 'text-white' : 'text-slate-500'
                }`
              }
              style={({ isActive }) => ({
                background: isActive ? 'var(--bg-card-hover)' : 'transparent',
                color: isActive ? 'var(--text-primary)' : 'var(--text-muted)',
              })}
            >
              <Icon size={18} />
              <span className="max-w-full truncate">{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}
