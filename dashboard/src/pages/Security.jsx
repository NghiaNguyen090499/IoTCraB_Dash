/**
 * @nhom     : cuaLot-system / Dashboard / Pages
 * @chucnang : Trang Security — bảng điều khiển bảo mật (admin only)
 *             - Thống kê tổng quan: user, login, audit log
 *             - Phân bổ role (biểu đồ donut)
 *             - Bảng audit log với filter theo action
 *             - Setup admin lần đầu
 * @lienquan : dashboard/src/services/api.js, services/auth/main.py
 * @alias    : security, audit, rbac, admin, dashboard
 */

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ShieldCheck, AlertTriangle, Users, Activity,
  LogIn, RefreshCw, Eye, Filter, Clock, Shield,
  UserCheck, UserX, ChevronDown
} from 'lucide-react'
import { format } from 'date-fns'
import api from '../services/api'
import { useAuthStore } from '../store/authStore'

/* Màu sắc và label cho từng loại action */
const ACTION_CONFIG = {
  'auth.login':       { label: 'Đăng nhập',      color: 'var(--accent-blue)',   icon: LogIn },
  'admin.setup':      { label: 'Thiết lập admin', color: 'var(--accent-purple)', icon: Shield },
  'user.role_change': { label: 'Đổi quyền',       color: 'var(--accent-amber)',  icon: ShieldCheck },
  'relay.on':         { label: 'Bật relay',        color: 'var(--accent-green)',  icon: Activity },
  'relay.off':        { label: 'Tắt relay',        color: 'var(--accent-red)',    icon: Activity },
  'ir.brightness':    { label: 'Đổi IR',           color: 'var(--accent-amber)',  icon: Activity },
}

/* Lấy config cho action, fallback nếu không có */
function getActionConfig(action) {
  return ACTION_CONFIG[action] || {
    label: action,
    color: 'var(--text-muted)',
    icon: Activity
  }
}

/* ── Stat Card ──────────────────────────────────────────────── */
function StatCard({ icon: Icon, label, value, color, subtitle }) {
  return (
    <div className="card flex min-w-0 items-center gap-4">
      <div
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl"
        style={{ background: `${color}20` }}
      >
        <Icon size={22} style={{ color }} />
      </div>
      <div className="min-w-0">
        <p className="text-2xl font-bold" style={{ fontFamily: "'JetBrains Mono', monospace" }}>
          {value}
        </p>
        <p className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>{label}</p>
        {subtitle && (
          <p className="mt-0.5 truncate text-xs" style={{ color }}>{subtitle}</p>
        )}
      </div>
    </div>
  )
}

/* ── Role Distribution Bar ──────────────────────────────────── */
function RoleBar({ distribution, total }) {
  const roles = [
    { key: 'admin',      label: 'Admin',      color: 'var(--accent-red)' },
    { key: 'technician', label: 'Kỹ thuật',   color: 'var(--accent-blue)' },
    { key: 'viewer',     label: 'Xem',        color: 'var(--accent-green)' },
  ]

  return (
    <div className="card">
      <div className="flex items-center gap-2 mb-4">
        <ShieldCheck size={16} style={{ color: 'var(--accent-purple)' }} />
        <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
          Phân bổ quyền
        </span>
      </div>

      {/* Bar visualization (thanh tiến trình ngang) */}
      <div className="w-full h-3 rounded-full overflow-hidden flex mb-4"
           style={{ background: 'var(--bg-primary)' }}>
        {roles.map(({ key, color }) => {
          const count = distribution?.[key] || 0
          const pct = total > 0 ? (count / total) * 100 : 0
          return pct > 0 ? (
            <div
              key={key}
              style={{ width: `${pct}%`, background: color, minWidth: pct > 0 ? '8px' : '0' }}
              title={`${key}: ${count}`}
            />
          ) : null
        })}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-3 sm:gap-4">
        {roles.map(({ key, label, color }) => (
          <div key={key} className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full" style={{ background: color }} />
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {label}: <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                {distribution?.[key] || 0}
              </span>
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ── Audit Log Table ────────────────────────────────────────── */
function AuditTable({ logs = [], isLoading }) {
  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <RefreshCw size={20} className="animate-spin" style={{ color: 'var(--accent-blue)' }} />
        <span className="ml-2 text-sm" style={{ color: 'var(--text-muted)' }}>Đang tải...</span>
      </div>
    )
  }

  return (
    <div className="overflow-x-auto">
      <table className="min-w-[720px] w-full text-sm">
        <thead>
          <tr style={{ background: 'var(--bg-card-hover)' }}>
            {['Thời gian', 'Hành động', 'Chi tiết', 'IP'].map((h) => (
              <th key={h} className="px-4 py-3 text-left text-xs font-medium"
                  style={{ color: 'var(--text-muted)' }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {logs.map((log) => {
            const cfg = getActionConfig(log.action)
            const ActionIcon = cfg.icon
            return (
              <tr key={log.id}
                  className="border-t transition-colors hover:bg-white/5"
                  style={{ borderColor: 'var(--border)' }}>
                <td className="px-4 py-3 text-xs font-mono" style={{ color: 'var(--text-muted)' }}>
                  {log.created_at
                    ? format(new Date(log.created_at), 'HH:mm:ss dd/MM/yyyy')
                    : '—'}
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <ActionIcon size={14} style={{ color: cfg.color }} />
                    <span className="text-xs font-medium" style={{ color: cfg.color }}>
                      {cfg.label}
                    </span>
                  </div>
                </td>
                <td className="px-4 py-3 text-xs" style={{ color: 'var(--text-muted)' }}>
                  {log.detail ? (
                    <code className="inline-block max-w-[320px] truncate rounded px-1.5 py-0.5 text-xs"
                          style={{ background: 'var(--bg-primary)', fontFamily: "'JetBrains Mono', monospace" }}>
                      {JSON.stringify(log.detail).slice(0, 80)}
                      {JSON.stringify(log.detail).length > 80 ? '...' : ''}
                    </code>
                  ) : '—'}
                </td>
                <td className="px-4 py-3 text-xs font-mono" style={{ color: 'var(--text-muted)' }}>
                  {log.ip_address || '—'}
                </td>
              </tr>
            )
          })}
          {logs.length === 0 && (
            <tr>
              <td colSpan={4} className="px-4 py-12 text-center"
                  style={{ color: 'var(--text-muted)' }}>
                Chưa có nhật ký nào
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}


/* ── Main Component ─────────────────────────────────────────── */
export default function Security() {
  const [actionFilter, setActionFilter] = useState('')
  const [logLimit, setLogLimit] = useState(50)
  const { user, token } = useAuthStore()
  const queryClient = useQueryClient()

  /* Kiểm tra user hiện tại có phải admin không */
  const isAdmin = user?.role === 'admin'

  /* Lấy thống kê bảo mật — chỉ gọi khi là admin */
  const { data: stats, isLoading: statsLoading } = useQuery({
    queryKey: ['security', 'stats'],
    queryFn: () => api.get('/auth/security/stats').then((r) => r.data),
    refetchInterval: 30000,
    enabled: isAdmin,
  })

  /* Lấy audit logs — chỉ gọi khi là admin */
  const { data: auditLogs = [], isLoading: logsLoading, refetch: refetchLogs } = useQuery({
    queryKey: ['security', 'audit-logs', actionFilter, logLimit],
    queryFn: () => {
      const params = { limit: logLimit }
      if (actionFilter) params.action = actionFilter
      return api.get('/auth/audit-logs', { params }).then((r) => r.data)
    },
    enabled: isAdmin,
  })

  /* Setup admin mutation (lần đầu) */
  const setupAdminMut = useMutation({
    mutationFn: () => api.post('/auth/setup-admin'),
    onSuccess: (resp) => {
      const data = resp.data
      // Cập nhật token mới với role admin
      useAuthStore.getState().setAuth({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        user: data.user
      })
      queryClient.invalidateQueries({ queryKey: ['security'] })
    }
  })

  /* Nếu chưa phải admin — hiển thị nút setup */
  if (!isAdmin) {
    return (
      <div className="flex h-full flex-col items-center justify-center animate-fade-in">
        <div className="card w-full max-w-md p-6 text-center sm:p-8">
          <div className="w-16 h-16 rounded-2xl mx-auto mb-4 flex items-center justify-center"
               style={{ background: 'rgba(139, 92, 246, 0.15)' }}>
            <Shield size={32} style={{ color: 'var(--accent-purple)' }} />
          </div>
          <h2 className="text-lg font-bold mb-2" style={{ color: 'var(--text-primary)' }}>
            Bảo mật hệ thống
          </h2>
          <p className="text-sm mb-6" style={{ color: 'var(--text-muted)' }}>
            Trang này chỉ dành cho admin. Nếu hệ thống chưa có admin,
            bạn có thể thiết lập quyền admin cho tài khoản hiện tại.
          </p>
          <button
            onClick={() => setupAdminMut.mutate()}
            disabled={setupAdminMut.isPending}
            className="btn-primary w-full justify-center"
          >
            {setupAdminMut.isPending ? (
              <><RefreshCw size={14} className="animate-spin" /> Đang xử lý...</>
            ) : (
              <><ShieldCheck size={14} /> Thiết lập Admin</>
            )}
          </button>
          {setupAdminMut.isError && (
            <p className="text-xs mt-3" style={{ color: 'var(--accent-red)' }}>
              {setupAdminMut.error?.response?.data?.detail || 'Có lỗi xảy ra'}
            </p>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
            Bảo mật
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Giám sát hoạt động và phân quyền hệ thống
          </p>
        </div>
        <button onClick={() => {
          queryClient.invalidateQueries({ queryKey: ['security'] })
        }} className="btn-ghost self-start sm:self-auto">
          <RefreshCw size={14} /> Làm mới
        </button>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          icon={Users}
          label="Tổng người dùng"
          value={stats?.total_users ?? '—'}
          color="var(--accent-blue)"
          subtitle={`${stats?.active_users ?? 0} đang hoạt động`}
        />
        <StatCard
          icon={LogIn}
          label="Đăng nhập hôm nay"
          value={stats?.logins_today ?? '—'}
          color="var(--accent-green)"
        />
        <StatCard
          icon={Activity}
          label="Tổng nhật ký"
          value={stats?.total_audit_logs ?? '—'}
          color="var(--accent-purple)"
        />
        <StatCard
          icon={ShieldCheck}
          label="Admin"
          value={stats?.role_distribution?.admin ?? '—'}
          color="var(--accent-red)"
          subtitle={`${stats?.role_distribution?.technician ?? 0} kỹ thuật viên`}
        />
      </div>

      {/* Role Distribution */}
      <RoleBar
        distribution={stats?.role_distribution}
        total={stats?.total_users || 0}
      />

      {/* Audit Log */}
      <div className="card p-0 overflow-hidden">
        {/* Filter bar */}
        <div className="flex flex-col gap-3 border-b px-4 py-3 lg:flex-row lg:items-center lg:justify-between"
             style={{ borderColor: 'var(--border)' }}>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Eye size={16} style={{ color: 'var(--accent-blue)' }} />
            <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
              Nhật ký hoạt động
            </span>
            <span className="text-xs px-2 py-0.5 rounded-full"
                  style={{ background: 'var(--bg-primary)', color: 'var(--text-muted)' }}>
              {auditLogs.length} bản ghi
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Bộ lọc hành động */}
            <div className="relative">
              <select
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
                className="text-xs rounded-lg px-3 py-1.5 border appearance-none pr-7"
                style={{
                  background: 'var(--bg-card-hover)',
                  color: 'var(--text-primary)',
                  borderColor: 'var(--border)',
                }}
              >
                <option value="">Tất cả</option>
                <option value="auth.login">Đăng nhập</option>
                <option value="admin.setup">Thiết lập admin</option>
                <option value="user.role_change">Đổi quyền</option>
                <option value="relay.on">Bật relay</option>
                <option value="relay.off">Tắt relay</option>
              </select>
              <ChevronDown size={12}
                className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--text-muted)' }}
              />
            </div>

            {/* Số lượng hiển thị */}
            <select
              value={logLimit}
              onChange={(e) => setLogLimit(Number(e.target.value))}
              className="text-xs rounded-lg px-3 py-1.5 border"
              style={{
                background: 'var(--bg-card-hover)',
                color: 'var(--text-primary)',
                borderColor: 'var(--border)',
              }}
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={200}>200</option>
            </select>

            <button onClick={() => refetchLogs()} className="btn-ghost text-xs px-2 py-1.5">
              <RefreshCw size={12} />
            </button>
          </div>
        </div>

        <AuditTable logs={auditLogs} isLoading={logsLoading} />
      </div>

      {/* Security Checklist */}
      <div className="card">
        <div className="flex items-center gap-2 mb-4">
          <AlertTriangle size={16} style={{ color: 'var(--accent-amber)' }} />
          <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
            Danh mục bảo mật
          </span>
        </div>

        <div className="space-y-2">
          {[
            { ok: true,  text: 'JWT access token hết hạn sau 15 phút' },
            { ok: true,  text: 'Refresh token lưu trong Redis (7 ngày)' },
            { ok: true,  text: 'RBAC 3 cấp: admin → technician → viewer' },
            { ok: true,  text: 'Rate limiting: auth 5r/m, API 30r/m' },
            { ok: true,  text: 'Audit log ghi nhận mọi hành động' },
            { ok: true,  text: 'Token lưu memory (không localStorage)' },
            { ok: true,  text: 'Google OAuth2 — không lưu mật khẩu' },
            { ok: false, text: 'SSL database: check_hostname tắt (development)' },
            { ok: false, text: 'HTTPS: chưa bật (development mode)' },
          ].map((item, i) => (
            <div key={i} className="flex items-center gap-3 px-3 py-2 rounded-lg"
                 style={{ background: item.ok ? 'rgba(34,197,94,0.05)' : 'rgba(245,158,11,0.05)' }}>
              {item.ok ? (
                <UserCheck size={14} style={{ color: 'var(--accent-green)' }} />
              ) : (
                <AlertTriangle size={14} style={{ color: 'var(--accent-amber)' }} />
              )}
              <span className="text-xs" style={{
                color: item.ok ? 'var(--accent-green)' : 'var(--accent-amber)'
              }}>
                {item.text}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
