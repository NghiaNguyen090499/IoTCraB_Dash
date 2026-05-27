# Phân tích hệ thống cuaLot IoT

Ngày lập: 2026-05-19  
Phạm vi: firmware ESP32-CAM, dashboard React, MQTT, các service FastAPI, cơ sở dữ liệu và hạ tầng Docker/Nginx trong repository hiện tại.

> Lưu ý: tài liệu này là snapshot phân tích trước đợt hardening ngày 2026-05-23, được giữ để truy vết rủi ro ban đầu. Không dùng các mục rủi ro bên dưới làm trạng thái hiện tại; trạng thái kiến trúc và bảo mật sau rà soát 2026-05-24 nằm ở `docs/KIEN_TRUC_TONG_QUAN_HE_THONG_IOT.md` và `docs/SECURITY_HARDENING_20260523.md`.

## 1. Tóm tắt điều hành

Hệ thống được thiết kế theo hướng IoT + SOA: thiết bị ESP32-CAM thu thập cảm biến và ảnh, gửi dữ liệu qua MQTT; backend tách thành các service độc lập cho xác thực, sensor, vision và điều khiển thiết bị; dashboard dùng REST để thao tác nghiệp vụ và MQTT WebSocket để xem dữ liệu realtime.

Các điểm tốt hiện có:

- Có phân lớp rõ: firmware, MQTT broker, API gateway, service nghiệp vụ, time-series DB, object storage, dashboard.
- Có RBAC qua Google OAuth2 + JWT với role `admin`, `technician`, `viewer`.
- Dashboard không publish lệnh điều khiển trực tiếp lên MQTT; lệnh relay phải đi qua Device Control Service.
- MQTT có username/password, ACL, LWT trạng thái offline, và dashboard được phân quyền read-only.
- Sensor Service có validation range và cơ chế alert cooldown để giảm spam email.
- Nginx có HTTPS, HSTS, security headers và rate limit.

Các rủi ro/thiếu sót quan trọng:

- MQTT đã chuyển sang TLS `8883`; vẫn cần tiếp tục tách credential theo từng thiết bị.
- ACL của user thiết bị dùng wildcard `cuaLot/+/...`, nên một credential thiết bị có thể giả danh nhiều `device_id`.
- Nhiều port nội bộ vẫn đang publish ra host (`8001-8004`, `8086`, `6379`, `9000`, `9002`), làm tăng bề mặt tấn công và có thể bypass Nginx.
- Dashboard có `VITE_MQTT_DASH_PASS`; mọi biến `VITE_` đều bị bundle ra browser, nên đây không được xem là secret.
- Kết nối PostgreSQL/Supabase đang tắt verify TLS hostname/certificate ở các DB client.
- Firmware trong repo dùng `DEVICE_ID = esp32cam_001`, trong khi Docker/dashboard dùng `esp32_devkit_001`; cần đồng bộ để tránh mất dữ liệu hoặc điều khiển sai thiết bị.
- Backend/dashboard đã hỗ trợ `water_level_percent`, nhưng firmware trong repo chưa có code đọc ADC/publish mực nước.
- Lệnh relay hiện trả `queued=true` khi đã publish MQTT, chưa có ACK từ ESP32 xác nhận relay thật sự bật/tắt.

## 2. Kiến trúc tổng thể

```text
ESP32-CAM
  |-- MQTT publish: sensor/dht11, sensor/water, camera/image, status
  |-- MQTT subscribe: control/relay, control/ir, control/interval, ota/trigger
  v
Mosquitto MQTT Broker
  |-- Sensor Service  -> InfluxDB
  |-- Vision Service  -> MinIO + PostgreSQL
  |-- Control Service -> MQTT control + PostgreSQL audit/schedule
  |-- Dashboard       -> MQTT WebSocket realtime read-only
  v
Nginx API Gateway
  |-- /api/v1/auth    -> Auth Service
  |-- /api/v1/sensors -> Sensor Service
  |-- /api/v1/vision  -> Vision Service
  |-- /api/v1/control -> Device Control Service
  |-- /mqtt           -> Mosquitto WebSocket
  v
React Dashboard
```

### 2.1 Các service theo SOA

| Service | Trách nhiệm chính | Giao tiếp | Lưu trữ |
|---|---|---|---|
| Auth Service | Google OAuth2, JWT, RBAC, duyệt user, audit bảo mật | REST | PostgreSQL, Redis |
| Sensor Service | Subscribe sensor MQTT, validate, ghi time-series, query lịch sử | MQTT + REST | InfluxDB |
| Vision Service | Subscribe ảnh JPEG, inference cua lột, lưu ảnh/event | MQTT + REST | MinIO, PostgreSQL |
| Device Control Service | Nhận lệnh REST, kiểm RBAC, publish MQTT control, audit, lịch relay | REST + MQTT | PostgreSQL |
| Dashboard | UI realtime, lịch sử, camera, relay, users, security | REST + MQTT WS | Zustand/React Query client-side |

Đây là kiến trúc SOA khá rõ: mỗi service có bounded context riêng và giao tiếp qua API/event. Điểm cần cải thiện là một số logic xác thực JWT đang bị copy giữa service, và nhiều service cùng chia sẻ PostgreSQL schema, làm tăng coupling khi schema thay đổi.

## 3. Luồng dữ liệu IoT

### 3.1 Luồng cảm biến

1. ESP32 đọc cảm biến theo `SENSOR_INTERVAL_SEC = 10`.
2. Firmware validate sơ bộ và publish JSON lên MQTT:
   - `cuaLot/{device_id}/sensor/dht11`
   - `cuaLot/{device_id}/sensor/water`
3. Sensor Service subscribe `cuaLot/+/sensor/#`, parse JSON và validate lần 2.
4. Dữ liệu hợp lệ được ghi vào InfluxDB measurement `sensor_data`.
5. Dashboard lấy realtime qua MQTT WebSocket và lịch sử qua REST `/api/v1/sensors/{device_id}/history`.

### 3.2 Luồng camera/AI

1. ESP32 chụp ảnh OV2640 mỗi `CAMERA_INTERVAL_SEC = 30`.
2. Ảnh JPEG binary được publish lên `cuaLot/{device_id}/camera/image` với QoS 0.
3. Vision Service subscribe ảnh, decode JPEG, chạy YOLOv8 ONNX hoặc fallback OpenCV.
4. Ảnh gốc và thumbnail được lưu vào MinIO; metadata lưu vào PostgreSQL `detection_events`.
5. Dashboard query `/api/v1/vision/events` để hiển thị ảnh và kết quả.

### 3.3 Luồng điều khiển relay

1. User bấm toggle trên dashboard.
2. Dashboard gọi REST `POST /api/v1/control/{device_id}/relay`.
3. Device Control Service verify JWT role `admin` hoặc `technician`.
4. Service publish MQTT tới `cuaLot/{device_id}/control/relay`.
5. ESP32 nhận JSON, parse `channel` và `state`, rồi set GPIO relay active-low.
6. Service ghi audit log vào PostgreSQL.

Lưu ý: response `queued=true` chỉ chứng minh lệnh đã được queue/publish, chưa chứng minh thiết bị đã thực thi thành công.

## 4. Phân tích từng cảm biến và actuator

## 4.1 DHT11 - nhiệt độ và độ ẩm không khí

### Cách hoạt động

- Cảm biến dùng thư viện `DHT`.
- Pin firmware: `GPIO13`.
- Dữ liệu đọc:
  - `temp_air`: nhiệt độ không khí, đơn vị độ C.
  - `humidity`: độ ẩm tương đối, đơn vị `%RH`.
- Trong vòng lặp firmware, cứ 10 giây đọc:
  - `dht.readTemperature()`
  - `dht.readHumidity()`
- Nếu giá trị là `NaN` hoặc ngoài range thì bỏ qua publish.

### Cách tính/xử lý

Firmware:

- Validate nhiệt độ không khí: `-10 <= temp_air <= 60`.
- Validate độ ẩm: `0 <= humidity <= 100`.
- Làm tròn:
  - `temp_air = round(temp_air * 10) / 10`
  - `humidity = round(humidity * 10) / 10`
- Payload MQTT:

```json
{
  "temp_air": 28.9,
  "humidity": 71.2,
  "ts": 123
}
```

`ts` hiện là uptime giây từ `millis()/1000`, không phải Unix timestamp thật.

Backend:

- Sensor Service validate lại:
  - `-10 <= temp_air <= 60`
  - `0 <= humidity <= 100`
- Ghi InfluxDB:
  - measurement: `sensor_data`
  - tag: `device_id`, `sensor_type=dht11`
  - fields: `temp_air`, `humidity`
- Alert độ ẩm:
  - thấp hơn `ALERT_HUMIDITY_MIN`, mặc định `40%`
  - cao hơn `ALERT_HUMIDITY_MAX`, mặc định `95%`
  - cooldown mặc định 1800 giây.

Dashboard:

- `SensorCard` đánh trạng thái theo `min`, `max`, `warnBuffer`.
- Với độ ẩm trong dashboard:
  - danger nếu `<40` hoặc `>95`.
  - warning nếu gần biên: `<50` hoặc `>85` vì `warnBuffer=10`.

### Nhận xét kỹ thuật

- DHT11 rẻ, dễ dùng nhưng độ chính xác thấp, phản hồi chậm, dễ sai trong môi trường ẩm/mặn.
- Nên cân nhắc DHT22/SHT31/SHT35 nếu cần độ tin cậy cao hơn.
- Nên bổ sung lọc median/moving average 3-5 mẫu để giảm nhiễu.

## 4.2 DS18B20 - nhiệt độ nước

### Cách hoạt động

- Cảm biến dùng OneWire + DallasTemperature.
- Pin firmware: `GPIO12`.
- Cần điện trở kéo lên 4.7k Ohm giữa DATA và VCC.
- Firmware đặt độ phân giải 12-bit:
  - precision lý thuyết: 0.0625 độ C.
  - thời gian conversion khoảng 750 ms.
- Firmware dùng non-blocking conversion:
  1. `sensors_request_water_temp()` bắt đầu conversion.
  2. Sau ít nhất 750 ms, `sensors_read_temp_water()` lấy kết quả.
  3. Sau khi đọc, request lần tiếp theo.

### Cách tính/xử lý

Firmware:

- Lấy sensor đầu tiên trên OneWire bus: `getTempCByIndex(0)`.
- Nếu trả `DEVICE_DISCONNECTED_C` hoặc `-127.0` thì xem là lỗi kết nối/pull-up.
- Validate firmware:
  - `5 <= temp_water <= 50`.
- Làm tròn:
  - `temp_water = round(temp_water * 100) / 100`.
- Payload MQTT:

```json
{
  "temp_water": 27.31,
  "ts": 123
}
```

Backend:

- Sensor Service validate chặt hơn firmware:
  - `10 <= temp_water <= 45`.
- Ghi InfluxDB:
  - measurement: `sensor_data`
  - tag: `device_id`, `sensor_type=ds18b20`
  - field: `temp_water`
- Alert nhiệt độ nước:
  - thấp hơn `15` độ C.
  - cao hơn `40` độ C.

Dashboard:

- `SensorCard` nhiệt độ nước dùng:
  - `min=15`, `max=40`, `warnBuffer=5`.
- Trạng thái:
  - danger: `<15` hoặc `>40`.
  - warning: `15-20` hoặc `35-40`.
  - normal: `20-35`.

### Nhận xét kỹ thuật

- Cách đọc non-blocking là hợp lý, tránh loop bị đứng 750 ms.
- GPIO12 là pin strapping trên một số ESP32; cần kiểm tra phần cứng để tránh lỗi boot khi cảm biến/pull-up làm sai mức điện áp lúc khởi động.
- Nên dùng server time làm timestamp chính khi ghi DB; `ts` từ firmware chỉ nên coi là uptime/debug.

## 4.3 Cảm biến mực nước

### Trạng thái hiện tại trong code

Backend và dashboard đã có logic cho mực nước:

- MQTT topic kỳ vọng: `cuaLot/{device_id}/sensor/water_level`.
- Payload kỳ vọng:

```json
{
  "water_level_percent": 58,
  "water_level_raw": 1520
}
```

Tuy nhiên firmware trong repository hiện chưa có code đọc ADC/publish `water_level`. Vì vậy phần mực nước đang chạy realtime nếu có một firmware khác hoặc thiết bị khác publish topic này; còn firmware ESP32-CAM trong repo chưa tạo dữ liệu đó.

### Cách tính/xử lý hiện có

Backend:

- Validate: `0 <= water_level_percent <= 100`.
- Alert:
  - thấp nếu `< ALERT_WATER_LEVEL_MIN`, mặc định `20%`.
  - cao nếu `> ALERT_WATER_LEVEL_MAX`, mặc định `85%`.
- Hiện chỉ kiểm tra alert, chưa ghi `water_level_percent` vào InfluxDB.

Dashboard:

- `WaterLevelGauge` clamp giá trị:
  - `safePercent = min(100, max(0, percent))`.
- Trạng thái:
  - offline nếu không có giá trị.
  - `low` nếu `percent <= 20`.
  - `high` nếu `percent >= 85`.
  - `normal` nếu nằm giữa.
- Frontend alert realtime tạo log nếu `water_level_percent <= 20`.

### Công thức cần triển khai ở firmware

Nếu dùng cảm biến analog qua ADC, cần hiệu chuẩn 2 điểm:

- `raw_empty`: ADC khi bể ở mức thấp nhất/chưa chạm nước.
- `raw_full`: ADC khi bể đầy hoặc mức chuẩn cao nhất.

Nếu ADC tăng khi nước cao:

```text
percent = clamp((raw - raw_empty) * 100 / (raw_full - raw_empty), 0, 100)
```

Nếu ADC giảm khi nước cao:

```text
percent = clamp((raw_empty - raw) * 100 / (raw_empty - raw_full), 0, 100)
```

Nên lấy trung bình/median 5-10 mẫu ADC trước khi tính `%`, vì cảm biến mực nước dạng analog thường nhiễu mạnh trong môi trường nước.

### Nhận xét kỹ thuật

- Cần bổ sung firmware publish `water_level_percent` và `water_level_raw`.
- Cần bổ sung InfluxDB field cho `water_level_percent` để xem lịch sử mực nước.
- Cần đồng nhất điều kiện alert: backend dùng `<20`, frontend dùng `<=20`; nên chọn một quy tắc duy nhất.

## 4.4 Camera OV2640 - cảm biến ảnh

### Cách hoạt động

- Board: AI-Thinker ESP32-CAM.
- Cảm biến ảnh: OV2640.
- Firmware cấu hình:
  - frame size mặc định: `FRAMESIZE_SVGA` 800x600.
  - JPEG quality: `12`.
  - XCLK: 20 MHz.
  - nếu có PSRAM: double buffer, frame trong PSRAM, `CAMERA_GRAB_LATEST`.
  - nếu không có PSRAM: giảm xuống `FRAMESIZE_CIF`, quality `20`.
- Ảnh được chụp mỗi 30 giây và publish binary JPEG qua MQTT topic `camera/image`.

### Cách tính/xử lý AI

Vision Service:

- Decode JPEG thành ảnh OpenCV BGR.
- Nếu có model ONNX:
  - resize/normalize về `640x640`.
  - chạy YOLOv8 qua OpenCV DNN.
  - lấy class có confidence lớn nhất vượt `CONFIDENCE_THRESHOLD`, mặc định `0.6`.
  - class map: `0=normal`, `1=molting`.
- Nếu không có model:
  - dùng fallback HSV:
    - mask pixel sáng/trắng: saturation thấp, value cao.
    - tính `bright_ratio = bright_pixels / total_pixels`.
    - nếu `bright_ratio > 0.15` thì kết luận `molting`.

### Nhận xét kỹ thuật

- Gửi ảnh JPEG lớn qua MQTT có thể làm broker/client tốn RAM; hiện `max_packet_size` là 512 KB.
- QoS 0 cho ảnh là hợp lý để tránh backlog, nhưng ảnh có thể mất khi mạng yếu.
- Fallback OpenCV chỉ là heuristic, độ tin cậy thấp; model YOLOv8 thật vẫn cần được train/đánh giá.
- VisionDB hiện convert `bbox` bằng `str(bbox)` rồi cast JSONB. Nếu `bbox` là dict Python, chuỗi dùng dấu nháy đơn có thể không phải JSON hợp lệ; nên dùng `json.dumps(bbox)`.
- MinIO bucket đang public read; cần cân nhắc quyền riêng tư ảnh.

## 4.5 Relay 4 kênh

### Cách hoạt động phần cứng

Relay module được cấu hình active-low:

```text
GPIO LOW  -> relay ON
GPIO HIGH -> relay OFF
```

Mapping firmware:

| Channel | GPIO | Vai trò |
|---|---:|---|
| 1 | GPIO14 | Bơm khí |
| 2 | GPIO15 | Đèn IR phụ |
| 3 | GPIO16 | Bơm nước |
| 4 | GPIO2 | Dự phòng |

Khi boot, firmware gọi `relay_init()`, set tất cả GPIO relay `HIGH` để tắt.

### Cách nhận lệnh

Device Control Service publish:

```json
{
  "channel": 1,
  "state": "on",
  "command_id": "uuid"
}
```

Firmware:

- Subscribe `cuaLot/{device_id}/control/relay`.
- Parse JSON.
- Validate `channel` từ 1 đến 4.
- Validate `state` là `on`, `off`, `1`, hoặc `0`.
- Gọi `relay_set(channel, state)`.

### Cơ chế duration và lịch

- Nếu REST request có `duration_sec` và `state=on`, Control Service tạo task `auto_off()` để publish lệnh `off` sau N giây.
- Admin có thể tạo lịch relay bằng cron:
  - `cron_on`: thời điểm bật.
  - `cron_off`: thời điểm tắt.
- APScheduler load lịch từ bảng `relay_schedule` và publish MQTT theo cron.

### Nhận xét kỹ thuật

- Dashboard hiện giữ relay state cục bộ sau khi bấm toggle. Nó chưa reconcile với `status.relays` từ ESP32, nên có thể lệch nếu:
  - thiết bị restart,
  - lệnh MQTT mất,
  - scheduler bật/tắt relay,
  - người khác điều khiển từ client khác.
- Cần có topic ACK hoặc status event:
  - `cuaLot/{device_id}/ack/relay`
  - payload gồm `command_id`, `channel`, `state`, `success`, `error`.
- Nên có interlock an toàn cho bơm nước/bơm khí, ví dụ không bật bơm nước nếu mực nước thấp.
- GPIO2/GPIO12/GPIO15 đều có ràng buộc boot/strapping trên ESP32; cần kiểm thử phần cứng để tránh relay/cảm biến ảnh hưởng boot.

## 4.6 IR LED PWM

### Cách hoạt động

- IR LED dùng PWM LEDC của ESP32.
- Pin: `GPIO4`.
- Tần số: `5 kHz`.
- Độ phân giải: 8-bit, giá trị PWM `0-255`.
- Lệnh MQTT:

```json
{
  "brightness": 80
}
```

### Cách tính

Firmware clamp brightness trong `0-100`, sau đó map:

```text
pwm_value = brightness * 255 / 100
```

Ví dụ:

- `0%` -> `0/255`, tắt.
- `50%` -> khoảng `127/255`.
- `100%` -> `255/255`, sáng tối đa.

### Nhận xét kỹ thuật

- GPIO4 cũng là flash LED onboard ESP32-CAM; khi dùng IR/flash cần kiểm soát nhiệt và dòng.
- Relay channel 2 cũng được đặt tên `Đèn IR`, trong khi IR PWM là cơ chế riêng. Cần phân biệt rõ:
  - Relay 2: cấp/tắt nguồn đèn IR phụ.
  - IR PWM GPIO4: điều chỉnh độ sáng LED onboard/phụ nếu đấu đúng.

## 5. Cách tính trên dashboard và database

### 5.1 SensorCard

Logic trạng thái chung:

```text
offline nếu value null/undefined
danger  nếu value < min hoặc value > max
warning nếu value < min + warnBuffer hoặc value > max - warnBuffer
normal  trong các trường hợp còn lại
```

Ví dụ nhiệt độ nước:

- `min=15`, `max=40`, `warnBuffer=5`.
- danger: `<15` hoặc `>40`.
- warning: `15-20` hoặc `35-40`.
- normal: `20-35`.

### 5.2 WaterLevelGauge

```text
safePercent = clamp(percent, 0, 100)
low         = percent <= 20
high        = percent >= 85
normal      = 20 < percent < 85
```

### 5.3 InfluxDB aggregation

Sensor history dùng Flux:

- `range(start, stop)` theo query REST.
- filter theo `device_id`.
- `aggregateWindow(every: interval, fn: mean, createEmpty: false)`.
- `pivot` để gom `_field` thành cột: `temp_air`, `humidity`, `temp_water`.

Ý nghĩa: mỗi điểm trên biểu đồ là trung bình trong cửa sổ `interval` như `1m`, `5m`, `10m`, `1h`.

### 5.4 Online/offline thiết bị

Sensor Service query bản ghi cuối trong 24h và tính:

```text
diff_sec = now_server - last_seen
online nếu diff_sec < 60
offline nếu diff_sec >= 60
```

Vì status thiết bị được publish mỗi 60 giây nhưng danh sách device lại dựa trên Influx sensor data, thiết bị có thể vẫn online qua MQTT status nhưng bị coi offline nếu không có sensor data gần đây.

## 6. Phân tích bảo mật

## 6.1 Điểm mạnh

- Không cho MQTT anonymous.
- Có Mosquitto ACL theo user:
  - `device_esp32`: publish sensor/camera/status, read control/ota.
  - `backend_server`: readwrite toàn bộ `cuaLot/#`.
  - `dashboard_client`: read-only sensor/camera/status/alerts.
- Dashboard không được publish control trực tiếp.
- REST API có JWT Bearer và RBAC.
- User mới cần admin duyệt, trừ user đầu tiên bootstrap.
- Refresh token lưu Redis và bị revoke khi logout/đổi role/disable.
- Audit log ghi hành động quan trọng như login, role change, relay control.
- Nginx có HTTPS, HSTS, security headers và rate limit.

## 6.2 Rủi ro và lỗ hổng kiến trúc

### MQTT TLS và credential thiết bị

ESP32/backend hiện dùng MQTT over TLS `8883`. Rủi ro còn lại là credential thiết bị vẫn dùng chung và ACL thiết bị còn wildcard theo `device_id`.

Khuyến nghị:

- Duy trì MQTT over TLS `8883`, không dùng `setInsecure()` trên firmware.
- Cấp credential riêng cho từng device.
- Dùng certificate client hoặc ít nhất username/password per-device.

### ACL wildcard cho thiết bị

ACL hiện tại:

```text
user device_esp32
topic write cuaLot/+/sensor/#
topic write cuaLot/+/camera/#
topic write cuaLot/+/status
```

Điều này cho phép user `device_esp32` publish vào bất kỳ `device_id` nào. Nếu một thiết bị bị lộ credential, attacker có thể giả dữ liệu cho toàn bộ fleet.

Khuyến nghị:

- Dùng user riêng theo device, ví dụ `device_esp32cam_001`.
- Dùng ACL `pattern` gắn username với topic.
- Hoặc thêm tầng Device Registry cấp token/ký payload theo device.

### Dashboard MQTT password là public

`VITE_MQTT_DASH_PASS` được build vào JavaScript client. Đây không thể là secret. ACL read-only giảm rủi ro nhưng attacker vẫn có thể đọc sensor/status/camera nếu lấy được credential.

Khuyến nghị:

- Không đưa MQTT password dài hạn vào browser.
- Dùng WebSocket proxy có JWT auth tại backend.
- Hoặc cấp token MQTT ngắn hạn theo user/session.

### Expose port nội bộ

Docker Compose publish nhiều service ra host:

- `8001-8004`: FastAPI services.
- `8086`: InfluxDB.
- `6379`: Redis.
- `9000/9002`: MinIO.
- `8883`: Mosquitto MQTT TLS.

Production nên chỉ public `80/443` và `8883` nếu ESP32 cần MQTT public, còn service nội bộ dùng Docker network.

### DB TLS verify bị tắt

Các DB client tạo SSL context:

```python
check_hostname = False
verify_mode = CERT_NONE
```

Điều này làm mất bảo vệ chống MITM khi kết nối PostgreSQL/Supabase qua Internet.

Khuyến nghị:

- Kết nối bằng hostname hợp lệ, không ép resolve sang IP nếu có thể.
- Bật verify certificate.
- Dùng CA bundle đúng của provider.

### Flux query injection

Sensor history build Flux bằng f-string với `device_id`, `from_time`, `to_time`, `interval`. Vì endpoint có auth nhưng input vẫn đến từ client, cần validate:

- `interval` chỉ cho enum hợp lệ: `1m`, `5m`, `10m`, `1h`.
- `from/to` parse ISO8601.
- `device_id` giới hạn regex an toàn.

### MinIO public read

Vision Service set bucket policy public read. Ảnh camera có thể chứa thông tin nhạy cảm về cơ sở nuôi.

Khuyến nghị:

- Dùng presigned URL ngắn hạn.
- Không public toàn bucket.
- Proxy ảnh qua backend kiểm JWT.

### Production đang dùng Vite dev server

Compose chạy dashboard bằng `Dockerfile.dev` và `vite --host 0.0.0.0`. Production nên build static assets và serve bằng Nginx/Caddy để giảm bề mặt HMR/dev server.

## 7. Phân tích SOA và coupling

## 7.1 Điểm đúng của SOA

- Tách service theo nghiệp vụ rõ:
  - Auth không xử lý sensor.
  - Sensor không xử lý relay.
  - Control không xử lý AI.
  - Vision không xử lý user management.
- MQTT đóng vai trò event bus cho dữ liệu thiết bị.
- REST đóng vai trò command/query API cho dashboard.
- Storage chọn đúng mục đích:
  - InfluxDB cho time-series.
  - PostgreSQL cho user/audit/event/schedule.
  - MinIO cho ảnh.
  - Redis cho refresh token/session.

## 7.2 Coupling còn tồn tại

- JWT verification code bị lặp ở nhiều service; nên đóng gói thành thư viện nội bộ hoặc introspection/auth middleware chung.
- Nhiều service cùng truy cập PostgreSQL schema; thay đổi bảng có thể ảnh hưởng nhiều service.
- `backend_server` có MQTT full access; nếu service backend nào bị compromise, attacker có thể publish control/sensor bất kỳ.
- `device_id` chưa thống nhất giữa firmware, seed DB và dashboard env.
- Dashboard vừa dùng REST vừa dùng MQTT, nhưng một số state như relay chưa đồng bộ với status thực từ thiết bị.

## 8. Vấn đề IoT cần chú ý

## 8.1 Reliability

- MQTT reconnect đã có ở firmware và backend.
- LWT trạng thái offline đã có cho ESP32.
- Chưa có offline buffer trên firmware: mất mạng là mất sensor sample/ảnh trong thời gian đó.
- Ảnh MQTT QoS 0 có thể mất khi mạng yếu, chấp nhận được nếu ảnh chỉ là telemetry gần realtime.
- Relay command chưa có application-level ACK.

## 8.2 Device identity và provisioning

Hiện firmware hard-code:

- WiFi secrets trong `secrets.h`.
- MQTT username/password.
- `MQTT_CLIENT_ID`.
- `DEVICE_ID`.

Điều này phù hợp prototype nhưng khó scale fleet. Nên có quy trình provisioning:

- device_id duy nhất.
- credential riêng.
- rotate secret.
- registry lưu metadata phần cứng/firmware version.

## 8.3 Time và timestamp

Firmware payload `ts` là uptime seconds, không phải Unix time. Backend InfluxDB dùng server time khi ghi point, nên lịch sử vẫn đúng theo thời điểm server nhận. Tuy nhiên nếu cần phân tích latency hoặc mất mạng, nên:

- đồng bộ NTP trên ESP32,
- gửi `device_ts_unix`,
- lưu cả `received_at` server-side.

## 8.4 Safety actuator

Relay điều khiển thiết bị vật lý nên cần rule an toàn:

- Không bật bơm nước khi mực nước thấp.
- Auto-off bắt buộc cho một số kênh.
- Watchdog trạng thái relay nếu MQTT mất kết nối lâu.
- Chống relay bật thoáng qua khi boot do GPIO floating/strapping.
- Ưu tiên thiết kế fail-safe: mất điện/mất firmware thì relay về OFF.

## 8.5 Observability

Hiện có log Docker và audit DB. Nên bổ sung:

- metrics Prometheus/Grafana cho request rate, MQTT reconnect, dropped messages, inference latency.
- structured logs JSON.
- correlation ID/command_id xuyên suốt từ REST -> MQTT -> ACK.
- alert backend persist vào DB thay vì chỉ email/frontend memory.

## 9. Các vấn đề cụ thể đang thấy trong code

| Mức | Vấn đề | Tác động | Khuyến nghị |
|---|---|---|---|
| Trung bình | MQTT credential dùng chung | Một credential lộ có thể ảnh hưởng nhiều thiết bị | Per-device credential hoặc client certificate |
| Cao | ACL device dùng wildcard `+` | Một thiết bị giả danh device khác | ACL theo device_id/user riêng |
| Cao | Public nhiều port nội bộ | Tăng bề mặt tấn công | Chỉ expose Nginx, broker TLS nếu cần |
| Cao | DB SSL verify disabled | MITM DB traffic | Bật certificate validation |
| Cao | Dashboard chứa MQTT password public | Ai có JS có thể đọc MQTT read-only | JWT-protected WS proxy hoặc token ngắn hạn |
| Trung bình | Firmware `esp32cam_001`, dashboard `esp32_devkit_001` | Mất dữ liệu/điều khiển sai device | Đồng bộ device registry/env/firmware |
| Trung bình | Water level chưa có firmware và chưa lưu Influx | Log/biểu đồ mực nước không hoàn chỉnh | Thêm ADC firmware + Influx field |
| Trung bình | Relay không có ACK | UI có thể báo bật nhưng thiết bị chưa bật | Thêm ack/status reconcile |
| Trung bình | Flux query f-string | Rủi ro injection/input lỗi | Validate enum/time/device_id |
| Trung bình | MinIO bucket public read | Lộ ảnh camera | Presigned URL/proxy auth |
| Trung bình | Vision `bbox` dùng `str(dict)` | Có thể lỗi JSONB khi có bbox | Dùng `json.dumps` |
| Thấp | Dashboard relay state local | Dễ lệch sau restart/scheduler | Bind UI với `status.relays` |
| Thấp | Production dùng Vite dev | Không tối ưu và tăng bề mặt | Build static dashboard |

## 10. Khuyến nghị ưu tiên triển khai

### P0 - nên làm trước khi vận hành thực tế

1. Đồng bộ `DEVICE_ID` giữa firmware, Docker env, seed DB và dashboard.
2. Đóng các port nội bộ, chỉ public `80/443`; nếu ESP32 cần Internet MQTT thì dùng MQTT TLS.
3. Tạo credential MQTT riêng cho từng thiết bị và sửa ACL không dùng wildcard tự do.
4. Loại bỏ MQTT password dài hạn khỏi browser; dashboard nên đi qua backend/proxy có JWT.
5. Bật verify TLS cho PostgreSQL/Supabase.
6. Thêm ACK relay và đồng bộ UI theo trạng thái thật từ ESP32.

### P1 - hoàn thiện dữ liệu và vận hành

1. Implement firmware mực nước:
   - đọc ADC,
   - calibrate `raw_empty/raw_full`,
   - publish `water_level_percent` và `water_level_raw`.
2. Lưu mực nước vào InfluxDB và đưa vào biểu đồ lịch sử.
3. Persist alert log server-side, không chỉ lưu memory trên dashboard.
4. Validate input history API để tránh Flux injection.
5. Sửa VisionDB dùng JSON chuẩn cho `bbox`.
6. Chuyển dashboard sang production static build.

### P2 - scale và maintainability

1. Tạo device registry/provisioning flow.
2. Thêm OTA update hoàn chỉnh, có ký firmware và rollback.
3. Thêm metrics/tracing/log tập trung.
4. Tách migration DB bằng Alembic thay vì SQL thủ công/runtime create.
5. Thêm integration test cho MQTT -> service -> DB và REST control -> MQTT -> ACK.

## 11. Kết luận

Hệ thống hiện phù hợp giai đoạn prototype/MVP và đã có nền tảng kiến trúc tốt: MQTT cho event realtime, REST cho nghiệp vụ, SOA theo domain, RBAC, audit log, time-series storage và AI pipeline. Điểm cần nâng cấp trước khi chạy production nằm chủ yếu ở lớp IoT security và operational reliability: MQTT TLS/per-device credential, đóng port nội bộ, đồng bộ identity thiết bị, ACK lệnh relay, hoàn thiện mực nước và chuẩn hóa persistence alert.

Nếu các điểm P0 được xử lý, hệ thống sẽ giảm đáng kể rủi ro giả mạo thiết bị, điều khiển relay trái phép, lộ dữ liệu cảm biến/camera và lỗi vận hành do state không đồng bộ.
