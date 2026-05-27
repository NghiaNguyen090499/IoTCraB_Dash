---
type: sml-foundation
tags: [mvp, roadmap, phases]
status: active
date: 2026-05-13
---

# SML_MVP — MVP & Roadmap

## Phase 1 — Foundation (Tuần 1–2) ← HIỆN TẠI
- [x] Setup monorepo, Docker Compose
- [x] Cấu hình Mosquitto + PostgreSQL + InfluxDB + Redis
- [x] Firmware ESP32: WiFi, MQTT, đọc DHT11 + DS18B20
- [x] Sensor Service: subscribe MQTT, lưu InfluxDB
- [ ] Test end-to-end: ESP32 → MQTT → Sensor Service → InfluxDB

## Phase 2 — Auth & Dashboard cơ bản (Tuần 3–4)
- [ ] Auth Service: Google OAuth2, JWT, RBAC
- [ ] Dashboard: Login page, route guard theo role
- [ ] Dashboard: SensorCard realtime (MQTT WebSocket)
- [ ] Dashboard: Chart lịch sử 24h (Recharts + REST)

## Phase 3 — Camera & Vision (Tuần 5–6)
- [ ] Firmware: chụp ảnh, publish MQTT binary
- [ ] Vision Service: nhận ảnh, lưu MinIO
- [ ] Thu thập dataset (≥200 positive + 200 negative), annotate
- [ ] Train YOLOv8n (100 epochs, imgsz=640)
- [ ] Tích hợp inference vào Vision Service
- [ ] Dashboard: CameraFeed + detection overlay

## Phase 4 — Control & Alert (Tuần 7–8)
- [ ] Firmware: subscribe relay/ir control
- [ ] Device Control Service + REST API
- [ ] Dashboard: RelayControl (RBAC-gated)
- [ ] Alert: email khi phát hiện cua lột / nhiệt độ bất thường
- [ ] Schedule tự động bật/tắt thiết bị (APScheduler)

## Phase 5 — Production Hardening (Tuần 9+)
- [ ] Nginx SSL (Let's Encrypt hoặc self-signed)
- [ ] Mosquitto ACL theo device_id
- [ ] OTA firmware update
- [ ] Monitoring: Grafana dashboard (InfluxDB source)
- [ ] Load test, stress test

## MVP Definition (Phase 1+2)
ESP32 gửi cảm biến → Dashboard hiển thị realtime + chart 24h.
Đăng nhập Google, phân quyền RBAC hoạt động.
