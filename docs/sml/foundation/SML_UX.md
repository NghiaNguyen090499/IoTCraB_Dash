---
type: sml-foundation
tags: [ux, ui, design, dashboard]
status: active
date: 2026-05-13
---

# SML_UX — UX & Design System

## Design Philosophy
- Dark mode mặc định (phù hợp môi trường trại nuôi, xem ban đêm)
- Realtime feedback (badge đỏ khi alert, indicator kết nối MQTT)
- RBAC visible: UI tự ẩn/hiện controls theo quyền, không hiện lỗi 403

## Color Palette
```
--bg-primary:    #0f1117   (background tối)
--bg-card:       #1a1d27   (card surface)
--bg-card-hover: #1e2235
--accent-blue:   #3b82f6   (primary action)
--accent-green:  #22c55e   (status tốt, bật)
--accent-red:    #ef4444   (alert, tắt)
--accent-amber:  #f59e0b   (cảnh báo)
--text-primary:  #f1f5f9
--text-muted:    #64748b
--border:        #2d3148
```

## Typography
- Font: Inter (Google Fonts)
- Heading: 600 weight
- Body: 400 weight
- Mono (sensor values): JetBrains Mono

## Layout — Dashboard chính
```
[Header: Logo | Tên trại | Avatar + dropdown]
[Sidebar: Navigation links | RBAC filtered]
[Main]:
  Row 1: SensorCard (nhiệt nước) | SensorCard (nhiệt KK) | SensorCard (độ ẩm)
  Row 2: CameraFeed (2/3 width) | RelayControl panel (1/3 width)
  Row 3: Chart nhiệt độ 24h (full width)
  Row 4: AlertBanner (khi có cua lột) | EventTimeline
```

## Component States
- SensorCard: normal (xanh) | warning (vàng) | danger (đỏ) | offline (xám)
- RelayControl: ON (xanh + icon sáng) | OFF (xám) | DISABLED (viewer role)
- CameraFeed: live | no-signal | detecting (overlay bbox)
- MQTT connection: connected (dot xanh) | reconnecting (dot vàng nhấp nháy) | disconnected (đỏ)

## RBAC UI Rules
- viewer: Relay toggle → disabled Badge "Chỉ xem"
- viewer: Users menu → ẩn hoàn toàn
- technician: Users menu → ẩn hoàn toàn
- admin: Tất cả hiển thị

## Pages
1. /login — Google sign-in button, gradient background
2. /dashboard — Trang chủ (mô tả trên)
3. /history — Chart picker + table lịch sử sensor
4. /devices — Danh sách device, last seen, status
5. /vision — Gallery ảnh phát hiện, filter by result
6. /users — CRUD user (admin only)
