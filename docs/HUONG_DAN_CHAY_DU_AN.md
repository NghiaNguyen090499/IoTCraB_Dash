# Hướng Dẫn Chạy Dự Án — cuaLot IoT System

Cập nhật: 2026-05-24

Kiến trúc chạy hiện tại: ESP32-CAM/ESP32 DevKit dùng MQTT TLS `8883`; dashboard đi qua Nginx HTTPS/WSS; backend gồm 4 FastAPI service; PostgreSQL dùng Supabase cloud; InfluxDB, Redis, MinIO và Mosquitto chạy trong Docker network.

## Điều Kiện Tiên Quyết

| Công cụ | Mục đích |
|---|---|
| Docker Engine + Docker Compose v2 | Chạy stack backend, dashboard và hạ tầng |
| openssl | Sinh secret/cert khi bootstrap |
| mosquitto_passwd | Tạo `mosquitto/passwd`; script sẽ bỏ qua nếu chưa cài |
| PlatformIO | Build/nạp firmware ESP32 |

## 1. Bootstrap Repo

```bash
cd /home/iot
bash scripts/setup.sh
```

Script sẽ tạo `.env` từ `.env.example`, sinh MQTT password file nếu có `mosquitto_passwd`, tạo thư mục `models/` và kiểm tra Docker. Sau đó chỉnh `.env` trước khi chạy stack.

Các biến bắt buộc cần kiểm tra:

| Nhóm | Biến |
|---|---|
| Public | `PUBLIC_HOST`, `CORS_ORIGINS` |
| Google OAuth2 | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI=https://<domain>/auth/callback` |
| JWT/Cookie | `JWT_SECRET_KEY`, `AUTH_COOKIE_SECURE=true`, `REFRESH_TOKEN_COOKIE_NAME` |
| PostgreSQL/Supabase | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS`, `DB_SSL_MODE=verify-full`, `DB_SSL_ROOT_CERT=/certs/supabase-ca.pem` nếu pin CA |
| MQTT | `MQTT_BROKER_HOST`, `MQTT_PASS`, `MQTT_DASH_PASS`, `MQTT_ESP32CAM_PASS`, `MQTT_ESP32_DEVKIT_PASS` |
| Storage/Vision | `MINIO_USER`, `MINIO_PASS`, `VISION_UPLOAD_TOKEN`, `IMAGE_URL_SIGNING_KEY` |
| Web Push | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` |

Sinh secret nhanh:

```bash
openssl rand -hex 32
```

## 2. Chuẩn Bị HTTPS Và MQTT TLS

Nginx production hiện dùng Let's Encrypt tại:

```text
nginx/letsencrypt/live/<PUBLIC_HOST>/fullchain.pem
nginx/letsencrypt/live/<PUBLIC_HOST>/privkey.pem
```

Nếu cấp mới certificate:

```bash
set -a
source .env
set +a
mkdir -p nginx/www/.well-known/acme-challenge nginx/letsencrypt
docker compose up -d nginx
docker compose --profile certbot run --rm certbot certonly \
  --webroot --webroot-path /var/www/certbot \
  -d "$PUBLIC_HOST" -d "www.$PUBLIC_HOST" \
  --agree-tos --register-unsafely-without-email --non-interactive
./scripts/sync_mqtt_certs.sh
docker compose restart mosquitto nginx
```

Gia hạn:

```bash
scripts/renew_https.sh
```

## 3. Khởi Động Stack

Production/default:

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f nginx auth-service sensor-service vision-service device-control-service
```

Compose mặc định chỉ publish ra host:

| Port | Service | Ghi chú |
|---:|---|---|
| 80 | Nginx | Redirect HTTPS, health, ACME |
| 443 | Nginx | Dashboard, REST API, MQTT WSS |
| 8883 | Mosquitto | MQTT TLS cho ESP32/backend |

Debug local trực tiếp port nội bộ:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev-ports.yml up -d
```

Override debug publish thêm `8001-8004`, `8086`, `6379`, `9000`, `9002`, `3000`. Không dùng override này trên Internet public.

## 4. Kiểm Tra Health

Qua gateway:

```bash
curl http://localhost/health
curl -k https://localhost/api/v1/vision/health
```

Qua container hoặc debug override:

```bash
docker compose ps
docker compose exec auth-service python -c "import urllib.request; print(urllib.request.urlopen('http://localhost:8001/health').read())"
docker compose exec sensor-service python -c "import urllib.request; print(urllib.request.urlopen('http://localhost:8002/health').read())"
docker compose exec vision-service python -c "import urllib.request; print(urllib.request.urlopen('http://localhost:8003/health').read())"
docker compose exec device-control-service python -c "import urllib.request; print(urllib.request.urlopen('http://localhost:8004/health').read())"
```

Kiểm tra MQTT TLS:

```bash
mosquitto_pub -h "$PUBLIC_HOST" -p 8883 \
  --cafile /etc/ssl/certs/ca-certificates.crt \
  -u backend_server -P "$MQTT_PASS" \
  -t cuaLot/health -m ok
```

## 5. Nạp Firmware

ESP32-CAM chính:

```bash
cd /home/iot/firmware
cp src/secrets.example.h src/secrets.h
# chỉnh WIFI, MQTT host, password theo .env
pio run -e esp32cam --target upload
pio device monitor --baud 115200
```

ESP32 DevKit tích hợp sensor/relay/water level:

```bash
pio run -e esp32_integrated --target upload
pio device monitor --baud 115200
```

Device ID mặc định:

| Node | Device ID | Vai trò |
|---|---|---|
| ESP32-CAM | `esp32cam_001` | Camera/AI, IR, relay 4 kênh nếu dùng board camera |
| ESP32 DevKit | `esp32_devkit_001` | Sensor chính, water level, relay control |

Dashboard tách ID qua `VITE_SENSOR_DEVICE_ID`, `VITE_CONTROL_DEVICE_ID`, `VITE_CAMERA_DEVICE_ID`.

## 6. Lệnh Vận Hành

```bash
docker compose logs -f sensor-service
docker compose restart vision-service
docker compose build device-control-service
docker compose up -d device-control-service
docker compose down
```

Không dùng `docker compose down -v` nếu cần giữ dữ liệu InfluxDB, Redis, MinIO và Mosquitto.

## Troubleshooting Nhanh

| Lỗi | Kiểm tra |
|---|---|
| Nginx không lên | Let's Encrypt cert trong `nginx/letsencrypt/live/<PUBLIC_HOST>/` có tồn tại và `PUBLIC_HOST` khớp config |
| MQTT TLS fail | `mosquitto/certs/fullchain.pem`, `privkey.pem`, `MQTT_BROKER_HOST`, NTP trên ESP32 |
| Service báo JWT fatal | `.env` thiếu `JWT_SECRET_KEY` hoặc còn `CHANGE_ME` |
| Supabase SSL fail | `DB_HOST` phải là hostname, không dùng IP; đặt `DB_SSL_ROOT_CERT=/certs/supabase-ca.pem` nếu cần |
| Dashboard MQTT fail | `VITE_MQTT_DASH_PASS` phải khớp user `dashboard_client`; ACL chỉ read-only |
| Ảnh Vision 401 | URL signed đã hết hạn hoặc `IMAGE_URL_SIGNING_KEY` đổi; reload gallery để lấy URL mới |
| Relay `acknowledged=false` | Thiết bị offline, firmware cũ chưa ACK, hoặc timeout `COMMAND_ACK_TIMEOUT_SEC` quá thấp |
