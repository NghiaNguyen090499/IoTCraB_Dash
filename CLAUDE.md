# CLAUDE.md — Quy tắc dự án cuaLot IoT System
# Đọc file này trước khi code bất kỳ thứ gì

## Tổng quan
Hệ thống IoT giám sát và điều khiển trại nuôi cua lột.
Kiến trúc SOA: 4 FastAPI services + React dashboard + ESP32 firmware.

## Quy tắc đặt tên
- Thư mục: kebab-case (device-control, auth-service)
- Component: PascalCase (SensorCard.jsx)
- Hook/util: camelCase (useMqtt.js)
- API endpoint: kebab-case (/api/v1/sensor-data)
- MQTT topic: lowercase/snake segment theo code hiện tại (cuaLot/{device_id}/sensor/water_level)
- DB table: snake_case (detection_events, audit_log)
- Env var: UPPER_SNAKE_CASE

## Commit Convention
- feat(sensor): thêm endpoint query lịch sử 7 ngày
- fix(vision): sửa lỗi crash khi JPEG corrupt
- docs(api): cập nhật swagger
- chore(docker): thêm healthcheck

## Ports
- Auth Service:    8001
- Sensor Service:  8002
- Vision Service:  8003
- Control Service: 8004
- MQTT TLS:        8883
- MQTT WebSocket:  /mqtt qua Nginx WSS
- PostgreSQL:       Supabase cloud (không có container local mặc định)
- InfluxDB:         8086 nội bộ; publish khi dùng docker-compose.dev-ports.yml
- Redis:            6379 nội bộ; publish khi dùng docker-compose.dev-ports.yml
- MinIO API:        9000 nội bộ; publish khi dùng docker-compose.dev-ports.yml
- MinIO Console:    9002 khi dùng docker-compose.dev-ports.yml
- Dashboard:        3000 nội bộ; publish khi dùng docker-compose.dev-ports.yml
- Nginx:            80/443 public

## Bảo mật quan trọng
- JWT access_token: 15 phút, lưu TRONG MEMORY (không localStorage)
- refresh_token: 7 ngày, lưu Redis (key: refresh:{user_id}) và httpOnly cookie
- MQTT: bắt buộc username/password, ACL theo user
- ESP32 credentials: lưu trong `firmware/src/secrets.h` local, không commit secret thật
- DS18B20: bắt buộc 4.7kΩ pullup DATA-VCC

## Hardware Notes
- ESP32-CAM cần nguồn 5V/3A riêng (không cấp qua UART programmer)
- DS18B20 đọc -127°C = lỗi pullup resistor
- MQTT max_packet_size = 512KB (cho ảnh JPEG SVGA)
- YOLOv8n (nano) dùng khi CPU-only: inference ~200-400ms

## Services phụ thuộc
Load order: redis/influxdb/minio/mosquitto → services → dashboard → nginx; PostgreSQL là Supabase cloud
