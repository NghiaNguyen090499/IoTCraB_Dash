/**
 * @nhom     : cuaLot-system / Dashboard / Pages
 * @chucnang : Trang Users — quản lý người dùng (admin only)
 *             API thật cho production, dữ liệu cục bộ cho Demo/Dev Mode
 * @lienquan : dashboard/src/services/api.js, dashboard/src/store/authStore.js
 * @alias    : users, admin, rbac, role, management, page
 */

import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { FlaskConical, RefreshCw, Users as UsersIcon } from 'lucide-react'
import { format } from 'date-fns'
import api from '../services/api'
import { useAuthStore } from '../store/authStore'

const ROLES = ['admin', 'technician', 'viewer']
const ROLE_COLORS = {
  admin: 'badge-red',
  technician: 'badge-blue',
  viewer: 'badge-gray',
}

const DEV_USERS_STORAGE_KEY = 'cuaLot_dev_users'

const DEFAULT_DEV_USERS = [
  {
    id: 'dev-admin',
    email: 'admin@demo.local',
    full_name: 'Admin Demo',
    avatar_url: null,
    role: 'admin',
    is_active: true,
    created_at: '2026-05-01T00:00:00.000Z',
    last_login: new Date().toISOString(),
  },
  {
    id: 'dev-tech',
    email: 'tech@demo.local',
    full_name: 'Tech Demo',
    avatar_url: null,
    role: 'technician',
    is_active: true,
    created_at: '2026-05-01T00:00:00.000Z',
    last_login: new Date().toISOString(),
  },
  {
    id: 'dev-viewer',
    email: 'viewer@demo.local',
    full_name: 'Viewer Demo',
    avatar_url: null,
    role: 'viewer',
    is_active: true,
    created_at: '2026-05-01T00:00:00.000Z',
    last_login: new Date().toISOString(),
  },
]

function loadDevUsers() {
  try {
    const stored = localStorage.getItem(DEV_USERS_STORAGE_KEY)
    return stored ? JSON.parse(stored) : DEFAULT_DEV_USERS
  } catch {
    localStorage.removeItem(DEV_USERS_STORAGE_KEY)
    return DEFAULT_DEV_USERS
  }
}

function saveDevUsers(users) {
  localStorage.setItem(DEV_USERS_STORAGE_KEY, JSON.stringify(users))
}

function formatLastLogin(value) {
  if (!value) return 'Chưa đăng nhập'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Chưa đăng nhập'
  return format(date, 'HH:mm dd/MM/yyyy')
}

export default function Users() {
  const queryClient = useQueryClient()
  const token = useAuthStore((state) => state.token)
  const isDemoToken = token?.startsWith('demo_token_')
  const [forceDevMode, setForceDevMode] = useState(false)
  const [devUsers, setDevUsers] = useState(loadDevUsers)
  const isDevMode = Boolean(isDemoToken || forceDevMode)

  useEffect(() => {
    saveDevUsers(devUsers)
  }, [devUsers])

  const usersQuery = useQuery({
    queryKey: ['auth', 'users'],
    queryFn: () => api.get('/auth/users').then((r) => r.data),
    enabled: !isDevMode,
  })

  const roleMut = useMutation({
    mutationFn: ({ userId, role }) => api.put(`/auth/users/${userId}/role`, { role }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['auth', 'users'] }),
  })

  const activeMut = useMutation({
    mutationFn: (userId) => api.put(`/auth/users/${userId}/active`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['auth', 'users'] }),
  })

  const users = isDevMode ? devUsers : usersQuery.data || []
  const isLoading = !isDevMode && usersQuery.isLoading
  const queryError = !isDevMode ? usersQuery.error : null

  const handleRefresh = () => {
    if (isDevMode) {
      setDevUsers(loadDevUsers())
      return
    }
    usersQuery.refetch()
  }

  const handleRoleChange = (userId, role) => {
    if (isDevMode) {
      setDevUsers((prev) => prev.map((user) => (user.id === userId ? { ...user, role } : user)))
      return
    }
    roleMut.mutate({ userId, role })
  }

  const handleToggleActive = (userId) => {
    if (isDevMode) {
      setDevUsers((prev) =>
        prev.map((user) => (user.id === userId ? { ...user, is_active: !user.is_active } : user)),
      )
      return
    }
    activeMut.mutate(userId)
  }

  const resetDevUsers = () => {
    setDevUsers(DEFAULT_DEV_USERS.map((user) => ({ ...user, last_login: new Date().toISOString() })))
  }

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
              Người dùng
            </h1>
            {isDevMode && <span className="badge-blue">Dev local</span>}
          </div>
          <p className="mt-0.5 text-sm" style={{ color: 'var(--text-muted)' }}>
            {users.length} tài khoản
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {!isDemoToken && (
            <button
              type="button"
              onClick={() => setForceDevMode((value) => !value)}
              className={forceDevMode ? 'btn-primary' : 'btn-ghost'}
            >
              <FlaskConical size={14} />
              {forceDevMode ? 'Dev: bật' : 'Dev: tắt'}
            </button>
          )}
          {isDevMode && (
            <button type="button" onClick={resetDevUsers} className="btn-ghost">
              <UsersIcon size={14} /> Khôi phục mẫu
            </button>
          )}
          <button onClick={handleRefresh} className="btn-ghost">
            <RefreshCw size={14} /> Làm mới
          </button>
        </div>
      </div>

      {isDevMode && (
        <div className="rounded-xl border px-4 py-3 text-sm" style={{ borderColor: 'rgba(59,130,246,0.25)', background: 'rgba(59,130,246,0.08)', color: 'var(--text-primary)' }}>
          Trang Users đang chạy bằng dữ liệu cục bộ. Có thể đổi role và bật/tắt tài khoản để test giao diện mà không gọi Auth Service.
        </div>
      )}

      {queryError && (
        <div className="rounded-xl border px-4 py-3 text-sm" style={{ borderColor: 'rgba(239,68,68,0.35)', color: 'var(--accent-red)' }}>
          {queryError.response?.data?.detail || 'Không tải được danh sách người dùng từ Auth Service.'}
        </div>
      )}

      <div className="card overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="min-w-[780px] w-full text-sm">
            <thead>
              <tr style={{ background: 'var(--bg-card-hover)' }}>
                {['Người dùng', 'Email', 'Role', 'Trạng thái', 'Lần cuối đăng nhập', 'Thao tác'].map((h) => (
                  <th
                    key={h}
                    className="px-4 py-3 text-left text-xs font-medium"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr
                  key={user.id}
                  className="border-t transition-colors hover:bg-white/5"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <td className="px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      {user.avatar_url ? (
                        <img src={user.avatar_url} alt={user.full_name} className="h-8 w-8 shrink-0 rounded-full" />
                      ) : (
                        <div
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
                          style={{ background: 'var(--accent-blue)' }}
                        >
                          {user.full_name?.[0] || 'U'}
                        </div>
                      )}
                      <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>
                        {user.full_name || '-'}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs" style={{ color: 'var(--text-muted)' }}>
                    {user.email}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <select
                        value={user.role}
                        onChange={(e) => handleRoleChange(user.id, e.target.value)}
                        className="rounded-lg border px-2 py-1 text-xs"
                        disabled={!isDevMode && roleMut.isPending}
                        style={{
                          background: 'var(--bg-card-hover)',
                          color: 'var(--text-primary)',
                          borderColor: 'var(--border)',
                        }}
                      >
                        {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                      <span className={ROLE_COLORS[user.role] || 'badge-gray'}>{user.role}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={user.is_active ? 'badge-green' : 'badge-gray'}>
                      {user.is_active ? 'Hoạt động' : 'Vô hiệu'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs" style={{ color: 'var(--text-muted)' }}>
                    {formatLastLogin(user.last_login)}
                  </td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() => handleToggleActive(user.id)}
                      className="btn-ghost whitespace-nowrap px-3 py-1 text-xs"
                      disabled={!isDevMode && activeMut.isPending}
                      style={{ color: user.is_active ? 'var(--accent-red)' : 'var(--accent-green)' }}
                    >
                      {user.is_active ? 'Vô hiệu hóa' : 'Kích hoạt'}
                    </button>
                  </td>
                </tr>
              ))}
              {users.length === 0 && !isLoading && (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center" style={{ color: 'var(--text-muted)' }}>
                    Không có người dùng nào
                  </td>
                </tr>
              )}
              {isLoading && (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center" style={{ color: 'var(--text-muted)' }}>
                    Đang tải danh sách người dùng...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
