# Kiến Trúc Tổng Quan Hệ Thống cuaLot IoT

Ngày rà soát: 2026-05-24

Phạm vi rà soát: mã nguồn trong `dashboard/`, `services/`, `firmware/`, `nginx/`, `mosquitto/`, `scripts/` và các tài liệu hiện có trong `docs/`.

Cập nhật sau hardening: các rủi ro trong mục 13 đã được xử lý trong `docs/SECURITY_HARDENING_20260523.md`; mục 13 phản ánh trạng thái mã nguồn hiện tại sau đợt rà soát 2026-05-24.

## 1. Tóm Tắt Hệ Thống

Hệ thống `cuaLot IoT` phục vụ giám sát và điều khiển trại nuôi cua lột. Thiết bị ESP32 thu thập dữ liệu cảm biến, gửi realtime qua MQTT; backend tách thành nhiều FastAPI service; dashboard React dùng REST API cho nghiệp vụ và MQTT WebSocket cho dữ liệu realtime.

Kiến trúc chính là SOA/microservice nhẹ:

```text
ESP32-CAM / ESP32 DevKit
  |  MQTT TLS 8883: sensor, status, camera, control
  |  HTTPS upload ảnh: /api/v1/vision/upload/{device_id} nếu dùng firmware upload thay MQTT
  v
Mosquitto MQTT Broker
  |  sensor/status -> Sensor Service -> InfluxDB + Web Push
  |  camera/image  -> Vision Service -> MinIO + PostgreSQL
  |  control/*     <- Device Control Service <- Dashboard REST
  v
FastAPI Services
  |  Auth Service
  |  Sensor Service
  |  Vision Service
  |  Device Control Service
  v
Nginx API Gateway
  |  /api/v1/auth
  |  /api/v1/sensors
  |  /api/v1/notifications
  |  /api/v1/vision
  |  /api/v1/control
  |  /mqtt WebSocket
  v
React Dashboard
```

Sơ đồ runtime hiện tại:

```mermaid
flowchart LR
  subgraph Device["Thiết bị"]
    Cam["ESP32-CAM\ncamera + DHT11 + DS18B20"]
    DevKit["ESP32 DevKit\nDHT11 + DS18B20 + water level + relay"]
  end

  subgraph Edge["Gateway public"]
    Nginx["Nginx\nHTTPS/WSS + rate limit"]
    Mosq["Mosquitto\nMQTT TLS 8883\nWS nội bộ 9001"]
  end

  subgraph App["Docker network cuaLot"]
    Dash["React Dashboard\nVite dev server"]
    Auth["Auth Service\nGoogle OAuth2 + JWT"]
    Sensor["Sensor Service\nMQTT subscriber + REST"]
    Vision["Vision Service\nAI + signed image API"]
    Control["Device Control\nREST -> MQTT + ACK"]
    Influx["InfluxDB\nsensor_data"]
    Redis["Redis\nrefresh token"]
    Minio["MinIO private bucket\ncamera-images"]
  end

  Supabase["Supabase PostgreSQL\nusers, audit, events, config"]

  Cam -- "MQTT TLS sensor/status/camera" --> Mosq
  DevKit -- "MQTT TLS sensor/status/ack" --> Mosq
  Nginx -- "/mqtt WSS" --> Mosq
  Nginx -- "/" --> Dash
  Nginx -- "/api/v1/auth" --> Auth
  Nginx -- "/api/v1/sensors, /notifications" --> Sensor
  Nginx -- "/api/v1/vision" --> Vision
  Nginx -- "/api/v1/control" --> Control
  Mosq -- "sensor/status/vision alerts" --> Sensor
  Mosq -- "camera/image" --> Vision
  Control -- "control/*" --> Mosq
  Sensor --> Influx
  Auth --> Redis
  Auth --> Supabase
  Vision --> Minio
  Vision --> Supabase
  Control --> Supabase
```

Sơ đồ giải thuật chi tiết từ ESP32 đọc cảm biến đến Dashboard hiển thị nằm trong `docs/ESP32_SENSOR_TO_DASHBOARD_FLOW.mmd`.

## 2. Công Nghệ Sử Dụng

| Lớp | Công nghệ | Vai trò |
|---|---|---|
| Frontend | React 18, Vite, React Router, React Query, Zustand, Tailwind CSS, MQTT.js, Recharts, Lucide | Dashboard realtime, quản trị user, điều khiển relay, xem camera/AI, cảnh báo |
| Backend API | Python FastAPI, Uvicorn, Pydantic, SQLAlchemy async, asyncpg | 4 service nghiệp vụ độc lập |
| Realtime IoT | Mosquitto MQTT, MQTT TLS, MQTT WebSocket qua Nginx | Giao tiếp thiết bị, realtime dashboard, lệnh điều khiển |
| Time-series DB | InfluxDB 2.7 | Lưu dữ liệu cảm biến theo thời gian |
| Relational DB | PostgreSQL/Supabase | User, audit log, detection events, lịch relay, cấu hình thiết bị, push subscriptions |
| Cache/token | Redis 7 | Lưu refresh token |
| Object storage | MinIO | Lưu ảnh camera và thumbnail |
| AI/Vision | OpenCV DNN ONNX, NumPy, fallback OpenCV heuristic | Phát hiện trạng thái cua lột từ ảnh |
| Gateway/HTTPS | Nginx, Let's Encrypt/Certbot | HTTPS termination, reverse proxy, rate limit, WSS proxy |
| Firmware | PlatformIO, Arduino framework, PubSubClient, WiFiClientSecure, ArduinoJson, DHT, OneWire, DallasTemperature, esp_camera | ESP32-CAM và ESP32 DevKit |
| Thông báo | Web Push, VAPID, Service Worker, pywebpush | Cảnh báo tới trình duyệt/điện thoại |
| Đóng gói | Docker Compose | Chạy toàn bộ stack backend/dashboard/infrastructure |

## 3. Cấu Trúc Mã Nguồn

```text
/home/iot
  dashboard/                 React dashboard
  services/auth/             Google OAuth2, JWT, RBAC, user, audit
  services/sensor/           MQTT sensor listener, InfluxDB, Web Push
  services/vision/           Camera image pipeline, AI detection, MinIO, PostgreSQL
  services/device-control/   Relay/IR/camera control, schedule, automation
  firmware/                  ESP32-CAM, ESP32 DevKit, test firmware
  nginx/                     API gateway, HTTPS, WSS proxy
  mosquitto/                 MQTT broker config, ACL, password file
  scripts/                   setup, DB init, test, HTTPS renew, cert sync
  docs/                      tài liệu vận hành/phân tích
```

## 4. Thành Phần Runtime

| Container/service | Port | Trách nhiệm |
|---|---:|---|
| `cuaLot-mosquitto` | 8883, expose 9001 | MQTT TLS cho ESP32/backend, WebSocket nội bộ cho dashboard qua Nginx |
| `cuaLot-influxdb` | 8086 | Time-series sensor data |
| `cuaLot-redis` | 6379 | Refresh token |
| `cuaLot-minio` | expose 9000, 9001; debug host 9000, 9002 | Lưu ảnh camera và console quản trị |
| `cuaLot-auth` | 8001 | Auth, user, audit/security |
| `cuaLot-sensor` | 8002 | Sensor API, MQTT subscriber, Web Push |
| `cuaLot-vision` | 8003 | Vision API, image ingestion, AI inference |
| `cuaLot-control` | 8004 | Điều khiển relay/IR/camera, lịch, automation |
| `cuaLot-dashboard` | expose 3000; debug host 3000 | Vite dev server dashboard |
| `cuaLot-nginx` | 80, 443 | API gateway, dashboard proxy, HTTPS/WSS |

Ghi chú: `docker-compose.yml` mặc định chỉ publish `80`, `443` và `8883`. Các port nội bộ (`8001-8004`, `8086`, `6379`, `9000`, `9002`, `3000`) chỉ publish khi chạy thêm `docker-compose.dev-ports.yml` để debug local.

## 5. API Gateway Và Routing

Nginx định tuyến theo path:

| Path public | Upstream |
|---|---|
| `/api/v1/auth/` | Auth Service `auth-service:8001` |
| `/api/v1/sensors/` | Sensor Service `sensor-service:8002` |
| `/api/v1/notifications/` | Sensor Service `sensor-service:8002` |
| `/api/v1/vision/images/` | Vision Service, không rate limit để tải gallery ảnh |
| `/api/v1/vision/` | Vision Service `vision-service:8003` |
| `/api/v1/control/` | Device Control Service `device-control-service:8004` |
| `/mqtt` | Mosquitto WebSocket `mosquitto:9001` |
| `/` | Dashboard `dashboard:3000` |

Nginx cũng xử lý:

- Redirect HTTP sang HTTPS, trừ `/health` và ACME challenge.
- TLS 1.2/1.3.
- HSTS cho HTTPS domain chính.
- Security headers: `X-Frame-Options`, `X-Content-Type-Options`, `X-XSS-Protection`, `Referrer-Policy`, `Permissions-Policy`.
- Rate limit: auth `5r/m`, API chung `30r/m`.

## 6. Backend Services

### 6.1 Auth Service

Nguồn chính: `services/auth/main.py`, `auth_utils.py`, `models.py`, `database.py`.

Trách nhiệm:

- Tạo Google OAuth2 URL.
- Nhận authorization code từ frontend và đổi token với Google.
- Lấy Google profile.
- Tạo hoặc cập nhật user trong PostgreSQL.
- Cấp JWT `access_token` và `refresh_token`.
- Lưu refresh token trong Redis với key `refresh:{user_id}`.
- RBAC với 3 role: `admin`, `technician`, `viewer`.
- Quản lý user và audit log.

Endpoint chính:

| Method | Path | Quyền | Chức năng |
|---|---|---|---|
| GET | `/api/v1/auth/google/url` | Public | Tạo URL đăng nhập Google |
| POST | `/api/v1/auth/callback` | Public | Đổi Google code lấy JWT |
| POST | `/api/v1/auth/refresh` | Refresh token | Cấp token mới |
| POST | `/api/v1/auth/logout` | Bearer token | Xóa refresh token khỏi Redis |
| GET | `/api/v1/auth/me` | Authenticated | Lấy user hiện tại |
| GET | `/api/v1/auth/users` | Admin | Danh sách user |
| PUT | `/api/v1/auth/users/{user_id}/role` | Admin | Đổi role |
| PUT | `/api/v1/auth/users/{user_id}/active` | Admin | Bật/tắt user |
| POST | `/api/v1/auth/setup-admin` | Authenticated, chỉ khi chưa có admin | Nâng user hiện tại thành admin đầu tiên |
| GET | `/api/v1/auth/audit-logs` | Admin | Xem audit log |
| GET | `/api/v1/auth/security/stats` | Admin | Thống kê bảo mật |

### 6.2 Sensor Service

Nguồn chính: `services/sensor/main.py`, `mqtt_handler.py`, `influx.py`, `push_service.py`, `db.py`.

Trách nhiệm:

- Kết nối MQTT bằng `aiomqtt`.
- Subscribe `cuaLot/+/sensor/#` và `cuaLot/+/status`.
- Parse JSON, validate range cảm biến.
- Ghi dữ liệu hợp lệ vào InfluxDB measurement `sensor_data`.
- Query latest/history/devices qua REST.
- Gửi Web Push khi có cảnh báo ngưỡng hoặc thiết bị offline.

MQTT sensor đang xử lý:

| Topic | Payload chính | Xử lý |
|---|---|---|
| `cuaLot/{device_id}/sensor/dht11` | `temp_air`, `humidity` | Validate, ghi InfluxDB với `sensor_type=dht11` |
| `cuaLot/{device_id}/sensor/water` | `temp_water` | Validate, ghi InfluxDB với `sensor_type=ds18b20`, kiểm tra cảnh báo nhiệt độ nước |
| `cuaLot/{device_id}/sensor/water_level` | `water_level_raw`, `water_level_percent` | Validate, ghi InfluxDB với `sensor_type=water_level`, kiểm tra cảnh báo mực nước |
| `cuaLot/{device_id}/status` | `online`, `status`, `wifi_rssi`, `uptime`, `relays` | Ghi nhận online/offline, gửi Web Push khi offline |

Endpoint chính:

| Method | Path | Quyền | Chức năng |
|---|---|---|---|
| GET | `/api/v1/sensors/{device_id}/latest` | viewer+ | Dữ liệu mới nhất |
| GET | `/api/v1/sensors/{device_id}/history` | viewer+ | Lịch sử theo `from`, `to`, `interval` |
| GET | `/api/v1/sensors/devices` | viewer+ | Danh sách thiết bị và last seen |
| POST | `/api/v1/sensors/thresholds` | admin | Lưu ngưỡng cảnh báo |
| GET | `/api/v1/notifications/vapid-public-key` | viewer+ | Lấy VAPID public key |
| POST | `/api/v1/notifications/subscriptions` | viewer+ | Lưu push subscription |
| GET | `/api/v1/notifications/subscriptions` | viewer+, admin có thể xem tất cả | Liệt kê subscription |
| DELETE | `/api/v1/notifications/subscriptions` | viewer+ | Tắt subscription |
| POST | `/api/v1/notifications/test` | viewer+ | Gửi thử Web Push |

### 6.3 Vision Service

Nguồn chính: `services/vision/main.py`, `mqtt_handler.py`, `detector.py`, `storage.py`, `db.py`.

Trách nhiệm:

- Subscribe ảnh JPEG binary từ MQTT topic `cuaLot/+/camera/image`.
- Nhận HTTPS upload ảnh tại `/api/v1/vision/upload/{device_id}` nếu firmware dùng đường upload thay MQTT.
- Decode JPEG bằng OpenCV.
- Chạy model ONNX qua OpenCV DNN nếu có `MODEL_PATH`; nếu không có model thì dùng fallback heuristic màu sáng.
- Upload ảnh gốc và thumbnail lên MinIO.
- Lưu metadata vào PostgreSQL bảng `detection_events`.
- Cho dashboard query gallery, xem ảnh và xác nhận kết quả.

Endpoint chính:

| Method | Path | Quyền | Chức năng |
|---|---|---|---|
| GET | `/api/v1/vision/events` | viewer+ | Danh sách detection event |
| GET | `/api/v1/vision/events/{event_id}` | viewer+ | Chi tiết event |
| GET | `/api/v1/vision/images/{object_name}` | Public theo code hiện tại | Stream ảnh từ MinIO qua API |
| POST | `/api/v1/vision/upload/{device_id}` | `X-Device-Token` | Thiết bị upload JPEG qua HTTPS |
| POST | `/api/v1/vision/events/{event_id}/confirm` | admin/technician | Xác nhận hoặc phủ nhận AI result |
| GET | `/api/v1/vision/stats` | viewer+ | Thống kê detection |

### 6.4 Device Control Service

Nguồn chính: `services/device-control/main.py`, `control.py`, `automation.py`, `scheduler.py`, `db.py`.

Trách nhiệm:

- Nhận lệnh REST từ dashboard.
- Kiểm tra role trước khi publish MQTT.
- Publish lệnh điều khiển relay, IR LED, camera, interval/config xuống ESP32.
- Ghi audit log vào PostgreSQL.
- Quản lý cấu hình thiết bị, tên relay, rule automation.
- Chạy APScheduler cho lịch bật/tắt relay.
- Subscribe sensor topics để tự động bật/tắt relay theo rule.

Endpoint chính:

| Method | Path | Quyền | Chức năng |
|---|---|---|---|
| POST | `/api/v1/control/{device_id}/relay` | admin/technician | Bật/tắt relay |
| GET | `/api/v1/control/{device_id}/config` | viewer+ | Lấy cấu hình thiết bị |
| PUT | `/api/v1/control/{device_id}/config` | admin/technician | Cập nhật tên relay, automation, MQTT LWT |
| POST | `/api/v1/control/{device_id}/ir` | admin/technician | Điều chỉnh IR LED |
| POST | `/api/v1/control/{device_id}/camera` | admin | Bật/tắt camera, chụp ngay, đổi framesize/quality |
| GET | `/api/v1/control/{device_id}/schedule` | admin | Xem lịch relay |
| POST | `/api/v1/control/{device_id}/schedule` | admin | Tạo lịch relay |
| DELETE | `/api/v1/control/{device_id}/schedule/{schedule_id}` | admin | Xóa lịch |
| GET | `/api/v1/control/history` | admin/technician | Lịch sử điều khiển |

## 7. Frontend Dashboard

Nguồn chính: `dashboard/src/App.jsx`, `services/api.js`, `services/mqtt.js`, `hooks/`, `pages/`.

### 7.1 Routing Và Phân Quyền UI

Route public:

- `/login`
- `/auth/callback`

Route sau đăng nhập:

- `/dashboard`
- `/history`
- `/devices`
- `/vision`
- `/alerts`
- `/users` chỉ admin ở route guard
- `/security` component tự kiểm tra role admin trước khi gọi API admin

`PrivateRoute` kiểm tra `user`, access token trong memory và trạng thái bootstrap phiên đăng nhập. Phân quyền UI chỉ là lớp bảo vệ trải nghiệm; quyền thật vẫn phải do backend kiểm tra bằng JWT/RBAC.

### 7.2 API Client

`dashboard/src/services/api.js` tạo Axios instance:

- `baseURL = VITE_API_BASE_URL || /api/v1`.
- Request interceptor tự gắn `Authorization: Bearer {token}`.
- Response interceptor tự gọi `/auth/refresh` khi gặp HTTP 401; refresh token đi qua httpOnly cookie.
- Nếu refresh thất bại thì clear auth và redirect `/login`.

Access token chỉ giữ trong memory; `sessionStorage` chỉ lưu metadata user để dựng lại UI trước khi refresh cookie hoàn tất.

### 7.3 MQTT Realtime Client

`dashboard/src/services/mqtt.js` dùng MQTT.js singleton:

- URL mặc định: `wss://{host}/mqtt` nếu dashboard chạy HTTPS, hoặc `ws://{host}/mqtt` nếu HTTP.
- Username: `dashboard_client`.
- Password: `VITE_MQTT_DASH_PASS`, quyền read-only theo ACL.
- Auto reconnect mỗi 3 giây.
- Hỗ trợ subscribe wildcard `+` ở client side.

Dashboard chỉ subscribe/read realtime. Lệnh điều khiển không publish MQTT trực tiếp mà gọi REST API của Control Service.

### 7.4 Các Trang Chính

| Trang | Nguồn | REST API | MQTT |
|---|---|---|---|
| Dashboard | `pages/Dashboard.jsx` | `/sensors/{device_id}/history`, `/vision/events`, `/control/{device_id}/relay` qua component | sensor dht11/water/water_level, camera image, status |
| History | `pages/History.jsx` | `/sensors/{device_id}/history` | Không cần, dùng lịch sử |
| Devices | `pages/Devices.jsx` | `/sensors/devices`, `/control/{device_id}/config` | Nhận automation status gián tiếp qua store nếu đã subscribe |
| Vision | `pages/Vision.jsx` | `/vision/events`, `/vision/events/{id}/confirm`, `/control/{device_id}/camera` | Không publish trực tiếp |
| Alerts | `pages/Alerts.jsx` | `/notifications/*` | Alert store nhận từ MQTT hooks |
| Users | `pages/Users.jsx` | `/auth/users`, `/auth/users/{id}/role`, `/auth/users/{id}/active` | Không |
| Security | `pages/Security.jsx` | `/auth/security/stats`, `/auth/audit-logs`, `/auth/setup-admin` | Không |

## 8. Firmware ESP32

### 8.1 ESP32-CAM Firmware Chính

Nguồn chính: `firmware/src/main.cpp`, `config.h`, `mqtt_client.cpp`, `camera.cpp`, `sensors.cpp`, `relay.cpp`, `ir_led.cpp`.

Build env chính: `firmware/platformio.ini`, `[env:esp32cam]`.

Phần cứng:

| Module | GPIO | Ghi chú |
|---|---:|---|
| DHT11 | GPIO13 | Nhiệt độ/độ ẩm không khí |
| DS18B20 | GPIO12 | Cần điện trở kéo lên 4.7k Ohm DATA-VCC |
| Relay 1 | GPIO14 | Active LOW |
| Relay 2 | GPIO15 | Active LOW |
| Relay 3 | GPIO16 | Active LOW |
| Relay 4 | GPIO2 | Active LOW, chú ý boot/LED onboard |
| IR LED | GPIO4 | LEDC PWM |
| OV2640 camera | Mapping AI-Thinker | JPEG capture |

Luồng khởi động:

1. `setup()` mở Serial.
2. Khởi tạo relay ở trạng thái OFF.
3. Khởi tạo IR LED OFF.
4. Khởi tạo DHT11 và DS18B20 non-blocking.
5. Khởi tạo camera OV2640.
6. Kết nối WiFi.
7. Cấu hình ArduinoOTA.
8. Khởi tạo MQTT TLS, set CA cert, set buffer 64KB.
9. Cài watchdog 30 giây.
10. Request conversion DS18B20 lần đầu.

Vòng lặp chính:

1. Feed watchdog.
2. Xử lý OTA.
3. Xử lý MQTT loop và reconnect.
4. Mỗi `sensor_interval_sec`, đọc DHT11 và DS18B20, validate rồi publish MQTT.
5. Camera chỉ chụp khi `camera_enabled=true` hoặc có lệnh `capture_now`.
6. Mỗi `status_interval_sec`, publish retained status.
7. Nếu WiFi mất kết nối thì gọi `WiFi.reconnect()`.

MQTT publish:

| Topic | Payload |
|---|---|
| `cuaLot/esp32cam_001/sensor/dht11` | `temp_air`, `humidity`, `ts` |
| `cuaLot/esp32cam_001/sensor/water` | `temp_water`, `ts` |
| `cuaLot/esp32cam_001/camera/image` | JPEG binary |
| `cuaLot/esp32cam_001/status` | `online`, `status`, `reason`, `device_id`, `wifi_rssi`, `uptime`, `heap`, `ir_bright`, `lwt_keepalive_sec`, `relays` |

MQTT subscribe:

| Topic | Hành động |
|---|---|
| `cuaLot/esp32cam_001/control/relay` | Parse JSON `channel`, `state`, set GPIO relay |
| `cuaLot/esp32cam_001/control/ir` | Parse `brightness`, set PWM IR LED |
| `cuaLot/esp32cam_001/control/camera` | Bật/tắt camera, đổi interval, framesize, quality, chụp ngay |
| `cuaLot/esp32cam_001/control/config` | Cập nhật `lwt_keepalive_sec`, lưu NVS, reconnect MQTT |
| `cuaLot/esp32cam_001/control/interval` | Đã có placeholder, hiện chưa áp dụng đầy đủ |
| `cuaLot/esp32cam_001/ota/trigger` | Đã có placeholder, chưa thực hiện HTTPUpdate |

### 8.2 ESP32 DevKit Firmware Tích Hợp

Nguồn: `firmware/src/dht11_relay_mqtt.cpp`, build env `[env:esp32_integrated]`.

Đây là firmware cho ESP32 DevKit V1, không phải ESP32-CAM. Điểm quan trọng là firmware này có mực nước:

| Module | GPIO | Ghi chú |
|---|---:|---|
| DHT11 | GPIO4 | Nhiệt độ/độ ẩm |
| DS18B20 | GPIO19 | Nhiệt độ nước |
| Water sensor analog | GPIO35 | Quy đổi raw 300-2400 sang 0-100% |
| Relay 1 kênh | GPIO5 | Active HIGH |

Device ID: `esp32_devkit_001`.

Topic publish thêm:

- `cuaLot/esp32_devkit_001/sensor/water_level`

Payload water level:

```json
{
  "water_level_raw": 1520,
  "water_level_percent": 58,
  "water_state": "normal",
  "min_raw": 300,
  "max_raw": 2400,
  "ts": 123,
  "device_id": "esp32_devkit_001"
}
```

### 8.3 Điểm Cần Lưu Ý Về Firmware

- ESP32-CAM firmware chính hiện chưa đọc/publish `water_level`. Chỉ ESP32 DevKit firmware tích hợp có phần này.
- `http_upload.cpp` có code upload ảnh qua HTTPS nhưng không nằm trong `build_src_filter` của `[env:esp32cam]`; firmware chính hiện publish ảnh qua MQTT.
- `VISION_UPLOAD_URL` dùng HTTPS và token riêng `SECRET_VISION_UPLOAD_TOKEN` nếu bật đường upload HTTP(S).
- `MQTT_MAX_PACKET_BYTES` trong ESP32-CAM là 64KB, nhỏ hơn `max_packet_size` Mosquitto 512KB. Với ảnh lớn hơn 64KB, firmware sẽ bỏ publish và yêu cầu giảm framesize/quality.
- `CAMERA_FRAMESIZE` mặc định `FRAMESIZE_QQVGA`, `CAMERA_JPEG_QUALITY=35`, phù hợp giới hạn buffer hiện tại.
- Dashboard tách `VITE_SENSOR_DEVICE_ID`, `VITE_CONTROL_DEVICE_ID` và `VITE_CAMERA_DEVICE_ID`; mặc định sensor/control là `esp32_devkit_001`, camera là `esp32cam_001`.

## 9. MQTT Topic Map

| Nhóm | Topic | Producer | Consumer |
|---|---|---|---|
| DHT11 | `cuaLot/{device_id}/sensor/dht11` | ESP32 | Sensor Service, Dashboard, Automation |
| Nhiệt độ nước | `cuaLot/{device_id}/sensor/water` | ESP32 | Sensor Service, Dashboard, Automation |
| Mực nước | `cuaLot/{device_id}/sensor/water_level` | ESP32 DevKit hoặc firmware có water sensor | Sensor Service, Dashboard, Automation |
| Ảnh camera | `cuaLot/{device_id}/camera/image` | ESP32-CAM | Vision Service, Dashboard indicator |
| Trạng thái | `cuaLot/{device_id}/status` | ESP32 | Sensor Service, Dashboard |
| Relay control | `cuaLot/{device_id}/control/relay` | Device Control Service | ESP32 |
| IR control | `cuaLot/{device_id}/control/ir` | Device Control Service | ESP32-CAM |
| Camera control | `cuaLot/{device_id}/control/camera` | Device Control Service | ESP32-CAM |
| Runtime config | `cuaLot/{device_id}/control/config` | Device Control Service | ESP32-CAM |
| Interval control | `cuaLot/{device_id}/control/interval` | Device Control Service | ESP32-CAM placeholder |
| OTA trigger | `cuaLot/{device_id}/ota/trigger` | Backend/admin tương lai | ESP32-CAM placeholder |
| Automation alert | `cuaLot/alerts/{device_id}/automation/{rule_name}` | Device Control Service | Dashboard |

## 10. Chi Tiết Các Luồng Xử Lý

### 10.1 Đăng Nhập Google OAuth2

1. User mở `/login`.
2. Frontend gọi `GET /api/v1/auth/google/url`.
3. Auth Service tạo Google OAuth2 URL với `client_id`, `redirect_uri`, scope `openid email profile`.
4. Browser redirect sang Google.
5. Google redirect về `/auth/callback?code=...`.
6. `AuthCallback.jsx` lấy `code`, gọi `POST /api/v1/auth/callback`.
7. Auth Service đổi code lấy Google access token.
8. Auth Service gọi Google userinfo, lấy `google_id`, email, name, avatar.
9. Auth Service tìm hoặc tạo user PostgreSQL, user mới mặc định role `viewer`.
10. Auth Service tạo JWT access token và refresh token.
11. Refresh token được lưu Redis.
12. Frontend lưu access token trong Zustand memory; `sessionStorage` chỉ giữ user metadata để bootstrap UI, rồi redirect `/dashboard`.

### 10.2 Dữ Liệu Cảm Biến Realtime

1. ESP32 đọc DHT11, DS18B20 hoặc water sensor theo chu kỳ.
2. ESP32 validate sơ bộ và publish JSON lên MQTT.
3. Sensor Service nhận topic `cuaLot/+/sensor/#`.
4. Sensor Service parse JSON và validate lần hai:
   - `temp_air`: -10 đến 60 độ C.
   - `humidity`: 0 đến 100%.
   - `temp_water`: 10 đến 45 độ C ở backend.
   - `water_level_percent`: 0 đến 100%.
   - `water_level_raw`: 0 đến 4095.
5. Dữ liệu hợp lệ được ghi vào InfluxDB.
6. Dashboard đồng thời subscribe MQTT WebSocket và cập nhật UI realtime.
7. Nếu vượt ngưỡng, Sensor Service tạo Web Push tới role cấu hình trong `ALERT_PUSH_ROLES`.

### 10.3 Xem Lịch Sử Cảm Biến

1. User mở Dashboard hoặc History.
2. Frontend dùng React Query gọi `GET /api/v1/sensors/{device_id}/history`.
3. Axios gắn Bearer token.
4. Sensor Service verify JWT role `admin`, `technician` hoặc `viewer`.
5. Sensor Service query InfluxDB bằng Flux, dùng `range`, `filter`, `aggregateWindow`, `pivot`.
6. API trả mảng dữ liệu theo `ts`, `temp_air`, `humidity`, `temp_water`, `water_level_*`.
7. Frontend hiển thị chart/table bằng Recharts.

### 10.4 Điều Khiển Relay Thủ Công

1. User admin/technician bấm toggle relay trên dashboard.
2. Frontend gọi `POST /api/v1/control/{device_id}/relay` với body:

```json
{
  "channel": 1,
  "state": "on"
}
```

3. Device Control Service verify JWT role `admin` hoặc `technician`.
4. Service publish MQTT QoS 1 tới `cuaLot/{device_id}/control/relay`.
5. ESP32 nhận payload, parse JSON, kiểm tra `channel` từ 1 đến 4 và `state` là `on/off`.
6. ESP32 set GPIO relay theo active LOW hoặc active HIGH tùy firmware.
7. Control Service ghi audit log `relay.on` hoặc `relay.off`.
8. ESP32 publish ACK tới `cuaLot/{device_id}/ack/{command_id}` sau khi xử lý lệnh.
9. API trả `queued=true`, `command_id`, `acknowledged` và `device_ack` nếu nhận ACK trong `COMMAND_ACK_TIMEOUT_SEC`.
10. ESP32 publish status định kỳ hoặc ngay sau khi đổi relay ở firmware DevKit.

Lưu ý: `queued=true` chỉ xác nhận service đã publish MQTT. `acknowledged=true` mới cho biết firmware hiện tại đã phản hồi ACK thành công; nếu thiết bị chạy firmware cũ hoặc offline thì API sẽ trả `acknowledged=false`.

```mermaid
sequenceDiagram
  participant U as Dashboard
  participant C as Control Service
  participant M as Mosquitto
  participant E as ESP32
  participant DB as PostgreSQL

  U->>C: POST /api/v1/control/{device_id}/relay
  C->>C: Verify JWT role admin/technician
  C->>M: publish control/relay {command_id}
  C->>DB: insert audit_log
  M->>E: deliver control/relay
  E->>E: set GPIO relay
  E->>M: publish ack/{command_id}
  M->>C: deliver ACK
  C-->>U: queued + acknowledged + device_ack
```

### 10.5 Automation Bơm Nước Và Quạt

1. Admin/technician cấu hình rule ở trang Devices.
2. Frontend gọi `PUT /api/v1/control/{device_id}/config`.
3. Control Service lưu `relay_channels`, `automation_rules`, `mqtt_config` vào PostgreSQL.
4. Control Service publish retained config tới `cuaLot/{device_id}/control/config`.
5. AutomationEngine subscribe `cuaLot/+/sensor/#`.
6. Khi nhận `water_level`, nếu rule `water_fill.enabled=true`:
   - Bật relay khi `water_level_percent <= start_below`.
   - Tắt relay khi `water_level_percent >= stop_at_or_above`.
7. Khi nhận `dht11` hoặc `water`, nếu rule `cooling_fan.enabled=true`:
   - Bật relay khi metric >= `start_above`.
   - Tắt relay khi metric <= `stop_at_or_below`.
8. Mỗi lần automation đổi relay, Control Service publish trạng thái tới `cuaLot/alerts/{device_id}/automation/{rule_name}`.
9. Dashboard nhận event automation qua MQTT và cập nhật store/alert.

### 10.6 Camera Và AI Vision

Có hai đường nhận ảnh trong codebase:

Đường MQTT hiện đang dùng trong ESP32-CAM firmware chính:

1. Admin mở trang Vision, gửi lệnh camera qua `POST /api/v1/control/{device_id}/camera`.
2. Control Service verify admin và publish `cuaLot/{device_id}/control/camera`.
3. ESP32-CAM nhận lệnh:
   - `enabled`: bật/tắt chụp định kỳ.
   - `interval_sec`: đổi chu kỳ chụp.
   - `framesize`: đổi kích thước.
   - `quality`: đổi JPEG quality.
   - `capture_now`: chụp một lần.
4. ESP32-CAM chụp JPEG và publish binary lên `cuaLot/{device_id}/camera/image`.
5. Vision Service subscribe topic này.
6. Vision Service chạy `_process_image`: detect -> upload MinIO -> trả metadata.
7. Vision Service lưu record vào `detection_events`.
8. Dashboard gọi `/vision/events` để xem gallery.
9. Technician/admin có thể xác nhận kết quả qua `/vision/events/{event_id}/confirm`.

Đường HTTPS upload có sẵn nhưng chưa build vào firmware chính:

1. ESP32 gửi POST JPEG tới `/api/v1/vision/upload/{device_id}`.
2. Nginx phục vụ endpoint này qua HTTPS; HTTP sẽ redirect sang HTTPS.
3. Vision Service kiểm tra header `X-Device-Token`.
4. Service kiểm tra kích thước, JPEG magic bytes, detect, upload MinIO, lưu DB.

### 10.7 Web Push Cảnh Báo

1. User mở trang Alerts.
2. Frontend register `/sw.js`.
3. Frontend gọi `/notifications/vapid-public-key`.
4. Browser tạo PushSubscription.
5. Frontend gửi subscription lên `/notifications/subscriptions`.
6. Sensor Service lưu endpoint, key `p256dh`, `auth` vào PostgreSQL.
7. Khi sensor vượt ngưỡng hoặc thiết bị offline, Sensor Service gửi Web Push tới user active có role nằm trong `ALERT_PUSH_ROLES`.
8. Service Worker hiển thị notification và khi click sẽ mở `/alerts`.

## 11. Cơ Sở Dữ Liệu

### 11.1 PostgreSQL/Supabase

Schema chính nằm trong `scripts/init_db.sql` và một phần được service tự `ALTER/CREATE` khi startup.

| Bảng | Service dùng | Nội dung |
|---|---|---|
| `users` | Auth | Google user, role, trạng thái active |
| `audit_log` | Auth, Control | Login, đổi role, relay, IR, camera control |
| `detection_events` | Vision | Ảnh, kết quả AI, confidence, bbox, xác nhận |
| `push_subscriptions` | Sensor | Web Push subscriptions |
| `device_config` | Control | Tên thiết bị, vị trí, relay labels, automation rules, MQTT config |
| `relay_schedule` | Control | Cron bật/tắt relay |
| `alert_config` | Sensor | Ngưỡng cảnh báo |

### 11.2 InfluxDB

Measurement: `sensor_data`.

Tags:

- `device_id`
- `sensor_type`: `dht11`, `ds18b20`, `water_level`

Fields:

- `temp_air`
- `humidity`
- `temp_water`
- `water_level_raw`
- `water_level_percent`

### 11.3 MinIO

Bucket mặc định: `camera-images`.

Vision Service tạo object theo pattern:

```text
{device_id}/{YYYYMMDD_HHMMSS}_{uuid8}.jpg
{device_id}/{YYYYMMDD_HHMMSS}_{uuid8}_thumb.jpg
```

MinIO bucket không cần public-read. Vision Service lưu object name dạng gateway path nội bộ, Event API ký lại URL bằng HMAC `IMAGE_URL_SIGNING_KEY`, và `/api/v1/vision/images/{object_name}` chỉ stream ảnh khi query `expires` + `token` hợp lệ.

## 12. Phương Pháp Bảo Mật Hiện Có

### 12.1 Xác Thực Và Phân Quyền

- Google OAuth2, không lưu mật khẩu người dùng nội bộ.
- JWT access token có `sub`, `role`, `exp`, `type=access`.
- Refresh token có `sub`, `exp`, `type=refresh`, lưu trong Redis để có thể revoke.
- RBAC 3 cấp:
  - `admin`: quản trị user, security, camera control, schedule.
  - `technician`: điều khiển relay/IR, xác nhận vision, cập nhật device config.
  - `viewer`: xem dashboard, sensor, vision, alerts.
- Audit log cho login, setup admin, đổi role, relay, IR, camera control.

### 12.2 Bảo Mật API/Gateway

- Nginx HTTPS với Let's Encrypt.
- HTTP redirect sang HTTPS cho phần lớn route.
- HSTS trên HTTPS domain chính.
- Rate limiting ở Nginx.
- Security headers cơ bản.
- CORS lấy từ `CORS_ORIGINS`.
- Pydantic validators cho command input, role, relay channel, camera config, automation rule.

### 12.3 Bảo Mật MQTT

- Mosquitto `allow_anonymous false`.
- Username/password qua `mosquitto/passwd`.
- ACL phân quyền:
  - username thiết bị phải trùng `device_id`, ACL dùng pattern `cuaLot/%u/...`.
  - `backend_server`: readwrite `cuaLot/#`.
  - `dashboard_client`: read-only sensor/camera/status/alerts.
- MQTT TLS listener port 8883.
- Dashboard dùng WSS qua Nginx `/mqtt`.
- Firmware dùng `WiFiClientSecure`, CA `ISRG Root X1`, đồng bộ NTP trước khi kết nối TLS.
- LWT retained status báo offline khi mất kết nối MQTT/WiFi.

### 12.4 Bảo Mật Thiết Bị

- Firmware tách credential vào `secrets.h`; repo chỉ có `secrets.example.h`.
- OTA có password `SECRET_OTA_PASSWORD`.
- Watchdog reset nếu loop bị treo quá lâu.
- Relay tắt toàn bộ khi boot và khi bắt đầu OTA.
- Runtime config LWT được clamp 5-300 giây và lưu NVS.

### 12.5 Bảo Mật Vision Upload Và Ảnh

- HTTPS upload endpoint yêu cầu `X-Device-Token` và so sánh bằng `secrets.compare_digest`.
- Giới hạn kích thước upload mặc định 2MB.
- Kiểm tra payload JPEG bắt đầu bằng magic bytes `0xff 0xd8`.
- MinIO bucket được giữ private; ảnh đi qua signed image endpoint thay vì public bucket policy.
- Ảnh stream có `X-Content-Type-Options: nosniff`.

## 13. Trạng Thái Rủi Ro Sau Hardening

| Mức | Vấn đề | Trạng thái hiện tại | Việc còn lại |
|---|---|---|---|
| Cao | PostgreSQL SSL verification bị tắt | DB client dùng hostname và `DB_SSL_MODE=verify-full`; không còn `CERT_NONE`/resolve IP | Đặt `DB_SSL_ROOT_CERT` nếu cần pin CA riêng; local non-TLS chỉ dùng `DB_SSL_MODE=disable` |
| Cao | Port nội bộ publish ra host | `docker-compose.yml` chỉ publish `80/443/8883`; port nội bộ chỉ `expose` trong Docker network | Dùng `docker-compose.dev-ports.yml` riêng khi debug local |
| Cao | Dashboard MQTT password nằm trong frontend | Đã gỡ hard-code; `dashboard_client` read-only theo ACL | Muốn ẩn hoàn toàn credential browser thì bổ sung MQTT WebSocket proxy/token ngắn hạn |
| Cao | MQTT ACL device dùng wildcard | Username thiết bị trùng `device_id`, ACL theo `cuaLot/%u/...`, password riêng theo device mặc định | Reflash thiết bị sau khi rotate secret |
| Cao | Vision upload từng có thể chạy qua plain HTTP | Nginx không còn mở upload trên HTTP; firmware upload dùng HTTPS và token riêng nếu bật | Với môi trường nghiêm ngặt, thêm mTLS/gateway riêng cho thiết bị |
| Trung bình | Token frontend lưu trong `sessionStorage` | Refresh token chuyển sang httpOnly secure cookie; access token ở memory | Tiếp tục giảm rủi ro XSS bằng CSP và kiểm soát dependency |
| Trung bình | User mới active viewer ngay | Sau khi có admin, user Google mới ở trạng thái inactive/pending | Admin cần duyệt user mới trong trang Users |
| Trung bình | Relay phụ thuộc firmware ACK mới | API chờ ACK `cuaLot/{device_id}/ack/{command_id}` và trả `acknowledged` | Thiết bị phải chạy firmware mới để phát ACK |
| Trung bình | Ảnh camera bị truy cập trực tiếp qua storage | MinIO bucket private; Event API trả signed URL; image endpoint kiểm tra `expires` và HMAC token | Rotate `IMAGE_URL_SIGNING_KEY` nếu nghi ngờ lộ link; không publish MinIO ra Internet |
| Trung bình | ESP32-CAM chưa publish water_level | DevKit là sensor/control node cho `water_level`; ESP32-CAM là camera node | Nếu muốn một board duy nhất, thêm water sensor vào firmware camera |
| Trung bình | Device ID chưa thống nhất | Dashboard/History/Vision đọc device ID từ env: sensor/control/camera tách riêng | Cập nhật `.env` theo ID thiết bị thực tế |
| Trung bình | Firmware camera dùng MQTT buffer 64KB | Ảnh lớn bị drop ở firmware dù broker cho 512KB | Dùng HTTPS upload hoặc tăng buffer có kiểm soát bộ nhớ; giữ QQVGA/QVGA nếu dùng MQTT |
| Thấp | Duplicate JWT verification code | `auth_verify.py` lặp ở nhiều service | Tách shared package hoặc internal auth library |
| Thấp | Placeholder interval/OTA | `/control/interval` và `/ota/trigger` trong firmware chưa hoàn thiện | Hoàn thiện hoặc ẩn khỏi API/UI nếu chưa dùng |
| Thấp | Demo/dev mode tồn tại trong frontend | Demo token và local dev users dùng để test UI | Đảm bảo không bật/hiển thị trong production build |

## 14. Đánh Giá Kiến Trúc

Điểm mạnh:

- Tách service rõ theo bounded context: Auth, Sensor, Vision, Control.
- Dữ liệu realtime dùng MQTT đúng với bài toán IoT.
- Dashboard không điều khiển thiết bị trực tiếp qua MQTT, giảm rủi ro bypass RBAC.
- Sensor data lưu InfluxDB phù hợp truy vấn history/aggregation.
- Ảnh lưu MinIO, metadata lưu PostgreSQL là phân tách hợp lý.
- Có audit log, RBAC, rate limit, MQTT ACL, TLS, LWT và Web Push.
- Firmware có watchdog, NTP/TLS, OTA, relay safe state.

Điểm cần ưu tiên:

1. Khóa bề mặt production: chỉ expose Nginx/MQTT, bật SSL verify DB, tách credential từng thiết bị.
2. Chuẩn hóa device ID và firmware đang dùng trong dashboard.
3. Duy trì ACK command trên mọi firmware production để UI biết thiết bị đã thực thi thật.
4. Quyết định đường ảnh chính: MQTT nhỏ gọn hoặc HTTPS upload; nếu dùng upload thì đưa `http_upload.cpp` vào build và giữ token riêng cho thiết bị.
5. Hoàn thiện quy trình duyệt user mới nếu hệ thống không cho người ngoài đăng nhập xem dữ liệu.

## 15. Tài Liệu Và File Nguồn Đã Rà Soát

Các file chính:

- `docker-compose.yml`
- `nginx/nginx.conf`
- `nginx/routes.conf`
- `mosquitto/mosquitto.conf`
- `mosquitto/acl`
- `dashboard/src/App.jsx`
- `dashboard/src/services/api.js`
- `dashboard/src/services/mqtt.js`
- `dashboard/src/hooks/useMqtt.js`
- `dashboard/src/pages/Dashboard.jsx`
- `dashboard/src/pages/Devices.jsx`
- `dashboard/src/pages/Vision.jsx`
- `dashboard/src/pages/Alerts.jsx`
- `services/auth/main.py`
- `services/auth/auth_utils.py`
- `services/sensor/main.py`
- `services/sensor/mqtt_handler.py`
- `services/sensor/influx.py`
- `services/vision/main.py`
- `services/vision/mqtt_handler.py`
- `services/vision/detector.py`
- `services/vision/storage.py`
- `services/device-control/main.py`
- `services/device-control/control.py`
- `services/device-control/automation.py`
- `services/device-control/scheduler.py`
- `firmware/platformio.ini`
- `firmware/src/main.cpp`
- `firmware/src/config.h`
- `firmware/src/mqtt_client.cpp`
- `firmware/src/camera.cpp`
- `firmware/src/sensors.cpp`
- `firmware/src/relay.cpp`
- `firmware/src/ir_led.cpp`
- `firmware/src/dht11_relay_mqtt.cpp`
- `scripts/init_db.sql`
