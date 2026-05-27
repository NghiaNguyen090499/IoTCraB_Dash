---
type: sml-foundation
tags: [prd, requirements, iot, cua-lot]
status: active
date: 2026-05-13
---

# SML_PRD — Product Requirements Document

## Mục tiêu
Xây dựng hệ thống IoT end-to-end giám sát và điều khiển trại nuôi cua lột tự động,
thay thế quy trình kiểm tra thủ công tốn nhân lực.

## Vấn đề cần giải quyết
1. Cua lột cần được thu hoạch trong khung giờ ngắn → bỏ lỡ = thiệt hại kinh tế
2. Nhiệt độ nước dao động ảnh hưởng tỷ lệ lột → cần theo dõi 24/7
3. Điều khiển bơm/đèn thủ công → tốn công, sai giờ

## Yêu cầu chức năng
### FR1 — Giám sát cảm biến
- Đọc nhiệt độ nước (DS18B20) mỗi 10 giây
- Đọc nhiệt độ + độ ẩm không khí (DHT11) mỗi 10 giây
- Hiển thị realtime trên dashboard
- Lưu lịch sử, query theo khoảng thời gian

### FR2 — Phát hiện cua lột (Computer Vision)
- Chụp ảnh JPEG từ ESP32-CAM mỗi 30 giây
- YOLOv8 detect: class "molting" | "normal"
- Cảnh báo ngay khi phát hiện cua lột (email + dashboard alert)
- Lưu ảnh + metadata, cho phép kỹ thuật viên xác nhận

### FR3 — Điều khiển thiết bị
- 4 kênh relay: bơm khí, đèn IR, bơm nước, dự phòng
- Điều khiển thủ công (RBAC: admin/technician)
- Lên lịch tự động (cron)
- Ghi audit log mọi thao tác

### FR4 — Quản lý người dùng & phân quyền
- Đăng nhập Google OAuth2
- 3 role: admin, technician, viewer
- Admin quản lý user, cấu hình ngưỡng
- Mọi action quan trọng ghi audit log

## Yêu cầu phi chức năng
- NFR1: API response < 200ms (trừ inference ~400ms)
- NFR2: Dashboard update realtime < 2 giây
- NFR3: Uptime 99% (watchdog ESP32, Docker restart policy)
- NFR4: Bảo mật: JWT 15 phút, MQTT ACL theo device_id
- NFR5: Hỗ trợ ≥ 10 thiết bị ESP32 đồng thời

## Phần cứng hiện có
- ESP32-CAM AI-Thinker (WiFi + Camera OV2640)
- DHT11 (nhiệt độ + độ ẩm không khí)
- DS18B20 IP67 (nhiệt độ nước, cần 4.7kΩ pullup)
- Relay 4-channel 5V
- IR LED 940nm (PWM dimming)
- Server Linux Ubuntu 22.04
