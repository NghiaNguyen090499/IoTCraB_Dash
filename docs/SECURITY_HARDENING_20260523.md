# Security Hardening 2026-05-23

Cập nhật rà soát: 2026-05-24.

Tài liệu này ghi lại các thay đổi đã áp dụng để xử lý nhóm rủi ro bảo mật trong hệ thống `cuaLot IoT`.

## Thay Đổi Đã Thực Hiện

| STT | Vấn đề | Trạng thái sau chỉnh sửa |
|---:|---|---|
| 1 | PostgreSQL SSL verification bị tắt | Các DB client không còn resolve host sang IP và mặc định dùng `DB_SSL_MODE=verify-full`. Có thể pin CA bằng `DB_SSL_ROOT_CERT`. |
| 2 | Port nội bộ publish ra host | `docker-compose.yml` chỉ expose nội bộ cho `8001-8004`, `8086`, `6379`, `9000`, `9001`, `3000`. File `docker-compose.dev-ports.yml` chỉ dùng khi debug local. |
| 3 | Mật khẩu MQTT dashboard nằm trong frontend | Gỡ hard-code khỏi compose; dùng `MQTT_DASH_PASS` riêng. Credential này vẫn là public ở browser nên ACL dashboard giữ read-only. |
| 4 | MQTT ACL device dùng wildcard | ACL đổi sang `pattern` theo username `%u`; username MQTT của firmware phải trùng `device_id`, và các device mặc định có password riêng. |
| 5 | Vision upload từng chạy plain HTTP | Gỡ HTTP exception ở Nginx; upload phải đi HTTPS. Firmware upload nếu dùng sẽ dùng `WiFiClientSecure` và `SECRET_VISION_UPLOAD_TOKEN`. |
| 6 | Token frontend lưu `sessionStorage` | Refresh token chuyển sang httpOnly cookie. Frontend chỉ giữ access token trong memory; `sessionStorage` chỉ lưu metadata user. |
| 7 | User mới active viewer ngay | Sau khi đã có admin, user Google mới được tạo `is_active=false` và phải chờ admin kích hoạt. User đầu tiên vẫn active để setup admin. |
| 8 | Relay chưa có ACK từ thiết bị | Control Service chờ ACK topic `cuaLot/{device_id}/ack/{command_id}`. Firmware ESP32-CAM và DevKit đã publish ACK cho relay command. |
| 9 | Ảnh MinIO từng public | Event API trả signed image URL có hạn; image endpoint yêu cầu `expires` và `token`; Vision Service xóa bucket policy public-read khi startup. |
| 10 | ESP32-CAM chưa publish `water_level` | Dashboard tách `VITE_SENSOR_DEVICE_ID` và `VITE_CAMERA_DEVICE_ID`; DevKit là sensor node chính cho water level, ESP32-CAM là camera node. |
| 11 | Device ID chưa thống nhất | Thêm `VITE_SENSOR_DEVICE_ID`, `VITE_CONTROL_DEVICE_ID`, `VITE_CAMERA_DEVICE_ID`; Dashboard/History/Vision đọc từ env. |

## Biến Môi Trường Cần Bổ Sung

Thêm hoặc kiểm tra các biến sau trong `.env`:

```env
DB_SSL_MODE=verify-full
DB_SSL_ROOT_CERT=/certs/supabase-ca.pem

AUTH_COOKIE_SECURE=true
AUTH_COOKIE_SAMESITE=lax
REFRESH_TOKEN_COOKIE_NAME=cuaLot_refresh

MQTT_DASH_PASS=CHANGE_ME_READONLY_DASHBOARD_MQTT_PASSWORD
MQTT_ESP32CAM_PASS=CHANGE_ME_ESP32CAM_MQTT_PASSWORD
MQTT_ESP32_DEVKIT_PASS=CHANGE_ME_ESP32_DEVKIT_MQTT_PASSWORD
MQTT_ESP32_SIM_PASS=CHANGE_ME_ESP32_SIM_MQTT_PASSWORD

COMMAND_ACK_TIMEOUT_SEC=5

VISION_UPLOAD_TOKEN=CHANGE_ME_SEPARATE_DEVICE_UPLOAD_TOKEN
IMAGE_URL_SIGNING_KEY=CHANGE_ME_IMAGE_URL_SIGNING_KEY
IMAGE_URL_TTL_SECONDS=604800

VITE_DEFAULT_DEVICE_ID=esp32_devkit_001
VITE_SENSOR_DEVICE_ID=esp32_devkit_001
VITE_CONTROL_DEVICE_ID=esp32_devkit_001
VITE_CAMERA_DEVICE_ID=esp32cam_001
```

Ghi chú:

- Với Supabase pooler, mount `certs/supabase-ca.pem` vào container và đặt `DB_SSL_ROOT_CERT=/certs/supabase-ca.pem`.
- Với local PostgreSQL không dùng TLS, đặt `DB_SSL_MODE=disable`.
- MQTT TLS không hỗ trợ chế độ insecure; nếu dùng CA riêng, cấu hình `MQTT_TLS_CA_CERT`.
- `MQTT_DASH_PASS` vẫn bị bundle vào frontend. Không dùng cùng password với `backend_server`; quyền an toàn đến từ ACL read-only của `dashboard_client`.
- Firmware hỗ trợ secret riêng theo target: `SECRET_MQTT_PASSWORD_ESP32CAM`, `SECRET_MQTT_PASSWORD_ESP32_DEVKIT`, `SECRET_MQTT_PASSWORD_ESP32_SIM`.

## Tạo Lại MQTT Password File

Sau khi đổi MQTT env, tạo lại `mosquitto/passwd`. Script sẽ sinh secret ngẫu nhiên cho các biến còn để trống hoặc còn placeholder:

```bash
bash scripts/setup.sh
docker compose restart mosquitto
```

Các user thiết bị mặc định:

- `esp32cam_001`
- `esp32_devkit_001`
- `esp32devkit_sim_001`
- `backend_server`
- `dashboard_client`

## Chạy Production Không Publish Port Nội Bộ

Mặc định:

```bash
docker compose up -d
```

Chỉ expose:

- `80`
- `443`
- `8883`

Nếu cần debug local bằng port trực tiếp:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev-ports.yml up -d
```

## Luồng ACK Relay

1. Dashboard gọi `POST /api/v1/control/{device_id}/relay`.
2. Control Service publish command có `command_id`.
3. ESP32 thực thi relay rồi publish:

```text
cuaLot/{device_id}/ack/{command_id}
```

Payload:

```json
{
  "command_id": "uuid",
  "device_id": "esp32_devkit_001",
  "command": "relay",
  "ok": true,
  "ts": 123
}
```

4. API trả thêm `acknowledged` và `device_ack`.

## Ảnh Vision

`/api/v1/vision/events` sẽ trả `image_url` và `thumbnail_url` có query:

```text
?expires=<unix_ts>&token=<hmac>
```

`/api/v1/vision/images/{object}` trả `401` nếu URL hết hạn hoặc token sai.

MinIO bucket `camera-images` không được publish ra Internet trong compose mặc định. Vision Service dùng MinIO credential nội bộ để đọc object và stream qua API gateway; khi debug bằng `docker-compose.dev-ports.yml`, chỉ dùng MinIO console/API trong mạng tin cậy.

## Ghi Nhận Bổ Sung 2026-05-24

- Các service `sensor`, `vision`, `device-control` fail sớm nếu thiếu `JWT_SECRET_KEY` hoặc còn dùng giá trị mặc định.
- Endpoint nghiệp vụ chỉ chấp nhận JWT `type=access`; refresh token không được dùng làm Bearer token để gọi API.
- Query lịch sử InfluxDB validate `from`, `to`, `interval` và escape `device_id` trước khi dựng Flux query.
- `scripts/init_db.sql` đã thêm cột `device_config.mqtt_config` để schema khởi tạo khớp với Control Service hiện tại.
