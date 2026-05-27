# Giai Thich Toan Bo He Thong cuaLot IoT

Tai lieu nay giai thich he thong theo luong du lieu thuc te trong repository: tu cam bien tren ESP32, qua MQTT TLS/HTTPS, den cac service backend, database, dashboard va canh bao. Muc tieu la giup doc hieu "du lieu di nhu the nao", "duoc ma hoa o dau", "server nhan va xu ly ra sao", va "cac giao thuc cam bien/MQTT/HTTP lien quan nhu the nao".

## 1. Tom Tat Kien Truc

He thong gom cac lop chinh:

```text
ESP32 DevKit / ESP32-CAM
  -> WiFi
  -> MQTT TLS 8883 hoac HTTPS 443
  -> Mosquitto / Nginx
  -> Sensor Service / Vision Service / Device Control Service / Auth Service
  -> InfluxDB / PostgreSQL-Supabase / MinIO / Redis
  -> Dashboard React qua HTTPS + MQTT WebSocket
  -> Web Push notification den dien thoai/trinh duyet
```

Vai tro tung thanh phan:

| Thanh phan | Vai tro |
|---|---|
| ESP32 DevKit | Doc DHT11, DS18B20, water level analog, dieu khien relay, publish MQTT |
| ESP32-CAM | Chup anh OV2640, publish anh qua MQTT hoac upload JPEG qua HTTPS, co the dieu khien relay/IR |
| Mosquitto | MQTT broker, nhan du lieu tu thiet bi va phan phoi cho backend/dashboard |
| Nginx | HTTPS termination, route API, proxy MQTT WebSocket `/mqtt` |
| Sensor Service | Subscribe MQTT sensor/status, validate, ghi InfluxDB, tao alert/Web Push |
| Vision Service | Nhan anh MQTT/HTTPS, AI detect, luu anh MinIO, luu event PostgreSQL |
| Device Control Service | Nhan lenh REST tu dashboard, publish MQTT control xuong ESP32 |
| Auth Service | Google OAuth/JWT/RBAC, user va audit |
| Dashboard | UI realtime, query REST API, subscribe MQTT WebSocket |
| InfluxDB | Time-series sensor data |
| PostgreSQL/Supabase | Users, detection events, device config, schedules, push subscriptions |
| MinIO | Luu anh camera va thumbnail |
| Redis | Refresh token/session cache |

## 2. Device ID Va Topic

He thong phan biet thiet bi bang `device_id`. Topic MQTT co dang:

```text
cuaLot/{device_id}/{nhom}/{loai}
```

Vi du:

```text
cuaLot/esp32_devkit_001/sensor/dht11
cuaLot/esp32_devkit_001/sensor/water
cuaLot/esp32_devkit_001/sensor/water_level
cuaLot/esp32_devkit_001/status
cuaLot/esp32_devkit_001/control/relay
cuaLot/esp32cam_001/camera/image
cuaLot/alerts/{device_id}/vision/molting
```

Trong cau hinh hien tai:

| Loai | Device ID |
|---|---|
| Sensor/control dashboard | `esp32_devkit_001` |
| Camera dashboard hien tai | `ocam_5cro_u_001` |
| Firmware ESP32-CAM mau trong repo | `esp32cam_001` |

Luu y quan trong: neu dashboard hoi `esp32cam_001` nhung Vision DB chi co anh cua `ocam_5cro_u_001`, Camera Feed se khong co anh. Device ID phai dong bo giua firmware/upload, database va bien `VITE_CAMERA_DEVICE_ID`.

## 3. Phan Cung Va Cam Bien

### 3.1 ESP32 DevKit

Firmware tich hop chinh cho DevKit nam o `firmware/src/dht11_relay_mqtt.cpp`.

| Thiet bi | Chan | Giao thuc/tin hieu | Du lieu |
|---|---:|---|---|
| DHT11 | GPIO4 | 1 day rieng cua DHT, khong phai Dallas 1-Wire | Nhiet do khong khi, do am |
| DS18B20 | GPIO19 | Dallas/Maxim 1-Wire | Nhiet do nuoc |
| Water level sensor | GPIO35 | Analog ADC1 | Raw 0-4095, phan tram muc nuoc |
| Relay 1 kenh | GPIO5 | Digital output active HIGH | Bat/tat relay |

DevKit publish sensor moi 10 giay va status moi 60 giay.

### 3.2 ESP32-CAM

Firmware ESP32-CAM chinh nam o `firmware/src/main.cpp`, `camera.cpp`, `mqtt_client.cpp`, `sensors.cpp`.

| Thiet bi | Chan | Giao thuc/tin hieu | Du lieu |
|---|---:|---|---|
| OV2640 camera | Mapping AI-Thinker | Camera parallel/I2S qua driver `esp_camera` | JPEG frame |
| DHT11 | GPIO13 | 1 day cua DHT | Nhiet do/Do am |
| DS18B20 | GPIO12 | Dallas/Maxim 1-Wire | Nhiet do nuoc |
| Relay 4 kenh | GPIO14/15/16/2 | Digital output active LOW | Relay state |
| IR LED | GPIO4 | PWM LEDC 8-bit | Do sang IR |

Camera mac dinh trong `config.h`:

```text
CAMERA_FRAMESIZE    = FRAMESIZE_QQVGA
CAMERA_JPEG_QUALITY = 35
```

So chat luong JPEG trong ESP32 camera: so cang thap thi anh cang net va file cang lon; so cang cao thi nen hon va file nho hon.

## 4. Bit/Protocol Cua Cam Bien

### 4.1 DHT11

DHT11 dung giao thuc 1 day rieng cua DHT, khong phai chuan Dallas 1-Wire cua DS18B20.

Moi lan doc DHT11 truyen 40 bit:

```text
8 bit humidity integer
8 bit humidity decimal
8 bit temperature integer
8 bit temperature decimal
8 bit checksum
```

Trong code, thu vien `DHT` doc va tra ve `float`:

```cpp
float temp = dht.readTemperature();
float hum  = dht.readHumidity();
```

Firmware lam tron:

```text
temp_air -> 0.1 do C
humidity -> 0.1 %
```

Payload MQTT:

```json
{
  "temp_air": 30.2,
  "humidity": 75.1,
  "ts": 12345,
  "device_id": "esp32_devkit_001"
}
```

### 4.2 DS18B20 Va OneWire

DS18B20 dung bus Dallas/Maxim 1-Wire. Tren bus nay co the co nhieu cam bien cung chung mot chan DATA, moi cam bien co ma ROM 64-bit duy nhat.

Trong firmware, code doc cam bien dau tien tren bus:

```cpp
OneWire oneWire(DS18B20_PIN);
DallasTemperature ds18b20(&oneWire);
ds18b20.setResolution(12);
float tempWater = ds18b20.getTempCByIndex(0);
```

Y nghia bit:

| Thuoc tinh | Gia tri trong he thong |
|---|---|
| Bus address cua tung DS18B20 | 64-bit ROM code |
| Do phan giai nhiet do | 12-bit |
| Buoc nhiet o 12-bit | 0.0625 do C |
| Thoi gian conversion toi da o 12-bit | Khoang 750 ms |
| Loi thuong gap | `-127.0` hoac `DEVICE_DISCONNECTED_C` |

Firmware ESP32-CAM dung non-blocking conversion: goi `requestTemperatures()`, cho khoang 750 ms, roi doc ket qua. DevKit integrated firmware goi conversion truc tiep trong vong doc sensor.

Payload MQTT:

```json
{
  "temp_water": 28.63,
  "ts": 12345,
  "device_id": "esp32_devkit_001"
}
```

### 4.3 Water Level Analog

Water sensor tren DevKit doc bang ADC:

```cpp
analogReadResolution(12);
analogSetPinAttenuation(WATER_SENSOR_PIN, ADC_11db);
int waterRaw = analogRead(WATER_SENSOR_PIN);
```

Y nghia bit:

| Thuoc tinh | Gia tri |
|---|---|
| ADC resolution | 12-bit |
| Raw range | 0-4095 |
| Chan firmware tich hop | GPIO35/D35 |
| Chan file test rieng | GPIO32/D32 |

Firmware map raw sang phan tram:

```text
WATER_LEVEL_RAW_MIN = 300
WATER_LEVEL_RAW_MAX = 2400
percent = map(raw, min, max, 0, 100), sau do constrain 0-100
```

Trang thai:

```text
percent <= 20  -> low
percent >= 85  -> high
con lai        -> normal
```

Payload MQTT:

```json
{
  "water_level_raw": 1520,
  "water_level_percent": 58,
  "water_state": "normal",
  "min_raw": 300,
  "max_raw": 2400,
  "ts": 12345,
  "device_id": "esp32_devkit_001"
}
```

## 5. Du Lieu Co Duoc Ma Hoa Khong?

Can phan biet 3 lop:

1. Cam bien -> ESP32: tin hieu dien/giao thuc phan cung, khong ma hoa.
2. ESP32 -> server qua MQTT TLS/HTTPS: du lieu duoc ma hoa tren duong truyen bang TLS.
3. Payload ung dung: JSON/JPEG khong duoc ma hoa rieng truoc khi dua vao MQTT/HTTP.

Noi ngan gon:

```text
DHT11/DS18B20/ADC raw signal: khong ma hoa
JSON sensor payload: khong ma hoa ung dung, chi serialize JSON
MQTT over TLS 8883: ma hoa transport
HTTPS upload/API 443: ma hoa transport
Web Push payload: duoc ma hoa theo Web Push subscription keys va gui qua push service
```

Vi du payload cam bien:

```json
{"temp_water":28.63,"ts":12345,"device_id":"esp32_devkit_001"}
```

Payload nay la JSON doc duoc neu nhin trong code. Khi gui qua MQTT TLS, nguoi nghe len tren mang khong doc duoc noi dung neu khong pha TLS. Broker Mosquitto sau khi giai TLS se nhin thay topic va payload de route cho subscriber.

## 6. MQTT TLS Tren He Thong

### 6.1 Broker Mosquitto

Mosquitto cau hinh:

```text
listener 8883
protocol mqtt
certfile /mosquitto/certs/fullchain.pem
keyfile /mosquitto/certs/privkey.pem
tls_version tlsv1.2
allow_anonymous false
password_file /mosquitto/config/passwd
acl_file /mosquitto/config/acl
max_packet_size 524288
max_keepalive 300
```

Y nghia:

| Cau hinh | Y nghia |
|---|---|
| `8883` | MQTT qua TLS cho ESP32 va backend |
| `9001` | MQTT WebSocket noi bo cho dashboard qua Nginx `/mqtt` |
| `allow_anonymous false` | Bat buoc username/password |
| `max_packet_size 524288` | Goi MQTT toi da 512 KB, ho tro anh JPEG |
| `max_keepalive 300` | Gioi han keepalive toi da |

### 6.2 Xac Thuc Va ACL

Mosquitto ACL:

```text
pattern write cuaLot/%u/sensor/#
pattern write cuaLot/%u/camera/#
pattern write cuaLot/%u/status
pattern write cuaLot/%u/ack/#
pattern read  cuaLot/%u/control/#
pattern read  cuaLot/%u/ota/#

user backend_server
topic readwrite cuaLot/#

user dashboard_client
topic read cuaLot/+/sensor/#
topic read cuaLot/+/camera/#
topic read cuaLot/+/status
topic read cuaLot/alerts/#
```

Dieu nay co nghia:

- Username ESP32 phai trung device id, vi du `esp32_devkit_001`.
- Device chi duoc ghi vao topic cua chinh no.
- Device chi duoc doc `control/#` va `ota/#` cua chinh no.
- Backend co quyen read/write toan bo topic `cuaLot/#`.
- Dashboard chi duoc read, khong duoc publish control truc tiep.

### 6.3 TLS Tren ESP32

ESP32 dung `WiFiClientSecure`, nap CA cert, dong bo NTP truoc khi TLS verify certificate:

```cpp
wifiClient.setCACert(ISRG_ROOT_X1_CA);
configTime(0, 0, NTP_SERVER_1, NTP_SERVER_2);
mqtt.setServer("nghiadev.click", 8883);
```

Neu thoi gian ESP32 sai, TLS co the fail vi certificate co han `notBefore/notAfter`. Vi vay firmware co buoc NTP truoc khi connect MQTT TLS.

### 6.4 MQTT Keepalive Va LWT

LWT la Last Will and Testament. Khi device connect, no dang ky payload offline voi broker. Neu device mat ket noi dot ngot, broker publish payload nay.

ESP32-CAM LWT:

```json
{
  "online": false,
  "status": "offline",
  "reason": "mqtt_lwt",
  "device_id": "esp32cam_001"
}
```

Keepalive khong phai interval publish sensor. Keepalive la cam ket "trong khoang nay client phai co packet/PINGREQ len broker". Theo MQTT, broker thuong ket luan client chet sau khoang `1.5 * keepalive`.

Vi du:

| Keepalive | Offline uoc tinh |
|---:|---:|
| 5 s | 8 s |
| 10 s | 15 s |
| 30 s | 45 s |
| 60 s | 90 s |

## 7. Luong Sensor Qua MQTT TLS

### 7.1 Tren Firmware

DevKit doc sensor moi 10 giay:

```text
1. Doc DHT11 temp/humidity
2. Doc DS18B20 temp_water
3. Doc water sensor analog raw
4. Quy doi water_level_percent
5. Serialize thanh JSON bang ArduinoJson
6. Publish MQTT qua TLS den Mosquitto
```

ESP32-CAM firmware co logic tuong tu cho DHT11/DS18B20 va camera.

### 7.2 MQTT Topics Sensor

| Topic | Payload chinh | QoS/retain |
|---|---|---|
| `cuaLot/{device_id}/sensor/dht11` | `temp_air`, `humidity`, `ts`, `device_id` | QoS 0 publish firmware hien tai |
| `cuaLot/{device_id}/sensor/water` | `temp_water`, `ts`, `device_id` | QoS 0 publish firmware hien tai |
| `cuaLot/{device_id}/sensor/water_level` | `water_level_raw`, `water_level_percent`, `water_state` | QoS 0 publish firmware hien tai |
| `cuaLot/{device_id}/status` | `online`, `wifi_rssi`, `uptime`, `heap`, `relays` | retained |

`status` duoc retain de dashboard/backend moi ket noi van thay trang thai gan nhat.

### 7.3 Sensor Service Nhan MQTT

Khi startup, Sensor Service:

```text
1. Ket noi InfluxDB
2. Tao bang push_subscriptions neu can
3. Start MQTT listener background
4. Subscribe:
   - cuaLot/+/sensor/#
   - cuaLot/+/status
   - cuaLot/alerts/+/vision/+
```

Ket noi MQTT backend dung `aiomqtt` va TLS context neu `MQTT_TLS=true` hoac port la `8883`.

Khi co message:

```text
topic -> extract device_id
payload bytes -> decode UTF-8 -> json.loads()
phan loai topic
validate range
ghi InfluxDB
kiem tra alert
```

Validate backend:

| Metric | Range backend |
|---|---|
| `temp_air` | -10 den 60 do C |
| `humidity` | 0 den 100 % |
| `temp_water` | 10 den 45 do C |
| `water_level_percent` | 0 den 100 % |
| `water_level_raw` | 0 den 4095 |

Neu payload JSON sai hoac range sai, Sensor Service bo qua va khong ghi DB.

### 7.4 Ghi InfluxDB

Influx measurement:

```text
measurement: sensor_data
tags:
  device_id
  sensor_type
fields:
  temp_air
  humidity
  temp_water
  water_level_raw
  water_level_percent
```

Vi du DHT11:

```text
sensor_data,device_id=esp32_devkit_001,sensor_type=dht11 temp_air=30.2,humidity=75.1
```

Vi du DS18B20:

```text
sensor_data,device_id=esp32_devkit_001,sensor_type=ds18b20 temp_water=28.63
```

Vi du water level:

```text
sensor_data,device_id=esp32_devkit_001,sensor_type=water_level water_level_raw=1520,water_level_percent=58
```

## 8. REST API Sensor Va Dashboard

Dashboard goi REST qua Axios base URL `/api/v1`. Nginx route `/api/v1/sensors/` ve Sensor Service.

Endpoint chinh:

| Method | Path | Vai tro |
|---|---|---|
| GET | `/api/v1/sensors/{device_id}/latest` | Lay gia tri moi nhat trong 1h |
| GET | `/api/v1/sensors/{device_id}/history` | Lay lich su theo `from`, `to`, `interval` |
| GET | `/api/v1/sensors/devices` | Liet ke device/sensor va last_seen |
| POST | `/api/v1/sensors/thresholds` | Luu nguong canh bao |

Query history dung Flux:

```text
range(from, to)
filter device_id
filter measurement sensor_data
aggregateWindow(every: interval, fn: mean)
pivot field thanh cot
sort theo _time
```

Dashboard dong thoi nhan realtime qua MQTT WebSocket va lay fallback/historical qua REST.

## 9. Dashboard Realtime Qua MQTT WebSocket

Browser khong noi MQTT TLS raw 8883 truc tiep trong code hien tai. Dashboard dung MQTT.js qua WebSocket:

```text
Dashboard
  -> wss://nghiadev.click/mqtt
  -> Nginx proxy /mqtt
  -> Mosquitto listener 9001 protocol websockets
```

Dashboard user:

```text
username = dashboard_client
password = VITE_MQTT_DASH_PASS
keepalive = 60
clientId = dashboard_xxxxxx
```

Dashboard subscribe:

```text
cuaLot/{device_id}/sensor/dht11
cuaLot/{device_id}/sensor/water
cuaLot/{device_id}/sensor/water_level
cuaLot/{device_id}/status
cuaLot/alerts/{device_id}/vision/+
cuaLot/alerts/{device_id}/automation/+
```

Dashboard chi duoc read theo ACL. Lenh dieu khien bat buoc di qua REST API Device Control Service, khong publish truc tiep tu browser.

## 10. Camera Va Vision

He thong co 2 duong dua anh len server.

### 10.1 Camera Qua MQTT

ESP32-CAM chup JPEG va publish binary:

```text
cuaLot/{device_id}/camera/image
payload = JPEG bytes
QoS = 0
```

Vision Service subscribe:

```text
cuaLot/+/camera/image
```

Sau khi nhan:

```text
1. bytes(message.payload) -> jpeg_bytes
2. extract device_id tu topic
3. detector.detect(jpeg_bytes)
4. upload anh goc + thumbnail len MinIO
5. luu metadata vao PostgreSQL detection_events
6. neu result=molting va confidence >= 0.6 thi publish alert MQTT
```

MQTT broker cho packet toi da 512 KB. Firmware ESP32-CAM hien dat `MQTT_MAX_PACKET_BYTES = 64 * 1024`, nen anh lon hon 64 KB se bi firmware tu choi publish. Neu muon anh lon hon, nen dung duong HTTPS upload hoac can than tang buffer.

### 10.2 Camera Qua HTTPS Upload

Firmware co module upload HTTP(S):

```text
POST https://nghiadev.click/api/v1/vision/upload/{device_id}
Content-Type: image/jpeg
X-Device-Token: VISION_UPLOAD_TOKEN
body: JPEG bytes
```

Vision Service validate:

| Dieu kien | Xu ly |
|---|---|
| Thieu `VISION_UPLOAD_TOKEN` server | 503 |
| Token sai | 401 |
| Anh vuot `VISION_MAX_UPLOAD_BYTES` | 413 |
| Body khong bat dau bang JPEG magic `FF D8` | 400 |

Sau do xu ly AI, MinIO, PostgreSQL giong MQTT image path.

### 10.3 Luu Anh Va Lay Anh

MinIO bucket mac dinh:

```text
camera-images
```

Object name:

```text
{device_id}/{YYYYMMDD_HHMMSS}_{uuid8}.jpg
{device_id}/{YYYYMMDD_HHMMSS}_{uuid8}_thumb.jpg
```

Anh khong public truc tiep tu MinIO. Vision API tra signed URL:

```text
/api/v1/vision/images/{object_name}?expires=...&token=...
```

`token` la HMAC tren `{object_name}:{expires}` bang `IMAGE_URL_SIGNING_KEY` hoac fallback `JWT_SECRET_KEY`. Browser load anh qua Nginx -> Vision Service -> MinIO stream.

### 10.4 Detection Event

PostgreSQL bang `detection_events` luu:

```text
id
device_id
image_url
thumbnail_url
detected_at
result: molting | normal | uncertain
confidence
bbox
is_confirmed
confirmed_by
confirmed_at
```

Dashboard Vision page goi:

```text
GET /api/v1/vision/events
GET /api/v1/vision/events?device_id=...
GET /api/v1/vision/images/...
```

## 11. Dieu Khien Thiet Bi

Dashboard khong publish MQTT control truc tiep. Dashboard goi REST:

```text
POST /api/v1/control/{device_id}/relay
POST /api/v1/control/{device_id}/camera
POST /api/v1/control/{device_id}/ir
PUT  /api/v1/control/{device_id}/config
```

Nginx route `/api/v1/control/` ve Device Control Service. Service kiem tra RBAC:

| Lenh | Quyen |
|---|---|
| Relay | admin, technician |
| IR | admin, technician |
| Camera | admin |
| Device config | admin, technician |
| Schedule | admin |

Sau khi hop le, Device Control Service publish MQTT:

```text
cuaLot/{device_id}/control/relay
cuaLot/{device_id}/control/camera
cuaLot/{device_id}/control/ir
cuaLot/{device_id}/control/config
```

Firmware subscribe `control/#`, parse JSON va thuc thi.

### 11.1 Relay ACK

Khi control relay, backend gan `command_id`. Firmware xu ly relay xong publish ACK:

```text
cuaLot/{device_id}/ack/{command_id}
```

Payload:

```json
{
  "command_id": "...",
  "device_id": "esp32_devkit_001",
  "command": "relay",
  "ok": true,
  "ts": 12345
}
```

API tra:

```json
{
  "queued": true,
  "command_id": "...",
  "acknowledged": true,
  "device_ack": {...}
}
```

`queued=true` chi co nghia backend da publish MQTT. `acknowledged=true` moi co nghia firmware da phan hoi.

### 11.2 Runtime Config MQTT LWT

Device config co truong:

```json
{
  "mqtt_config": {
    "lwt_keepalive_sec": 10
  }
}
```

Backend publish retained config xuong:

```text
cuaLot/{device_id}/control/config
```

Firmware ESP32-CAM doc `lwt_keepalive_sec`, clamp 5-300, luu NVS, set keepalive va reconnect MQTT de ap dung.

## 12. Canh Bao Va Web Push

Sensor Service tao alert khi:

| Su kien | Dieu kien |
|---|---|
| Nhiet do nuoc thap | `temp_water < ALERT_TEMP_WATER_MIN`, mac dinh 15 |
| Nhiet do nuoc cao | `temp_water > ALERT_TEMP_WATER_MAX`, mac dinh 40 |
| Muc nuoc thap | `water_level_percent <= ALERT_WATER_LEVEL_MIN`, mac dinh 20 |
| Device offline | Status/LWT `online=false` |
| Cua lot | Vision alert `molting` |

Co cooldown:

```text
ALERT_COOLDOWN_SEC = 60
```

Web Push:

```text
Dashboard -> register service worker /sw.js
Dashboard -> xin Notification permission
Dashboard -> lay VAPID public key
Browser -> tao PushSubscription(endpoint, p256dh, auth)
Dashboard -> POST subscription ve Sensor Service
Sensor Service -> pywebpush gui payload den endpoint
Browser/OS -> danh thuc service worker
sw.js -> showNotification()
```

VAPID:

| Bien | Vai tro |
|---|---|
| `VAPID_PUBLIC_KEY` | Public key cho browser subscribe |
| `VAPID_PRIVATE_KEY` | Private key backend dung ky/gui Web Push |
| `VAPID_SUBJECT` | Contact cua app/server |

`sent=1` trong backend chi co nghia push service cua trinh duyet da nhan request; OS dien thoai van co the chan, gom, hoac tre notification.

## 13. HTTP/HTTPS Va Nginx

Nginx expose:

```text
80  -> redirect HTTPS, tru health va ACME challenge
443 -> HTTPS + HTTP/2
```

Routes:

| Path | Service |
|---|---|
| `/api/v1/auth/` | Auth Service |
| `/api/v1/sensors/` | Sensor Service |
| `/api/v1/notifications/` | Sensor Service |
| `/api/v1/vision/` | Vision Service |
| `/api/v1/vision/images/` | Vision Service image streaming |
| `/api/v1/control/` | Device Control Service |
| `/mqtt` | Mosquitto WebSocket |
| `/` | Dashboard Vite app |

Nginx cung cap:

- TLS 1.2/1.3 cho HTTPS.
- HSTS.
- Rate limit API va auth.
- Security headers.
- WebSocket proxy cho MQTT dashboard.

## 14. Database

### 14.1 InfluxDB

Dung cho time-series sensor. Sensor Service ghi measurement `sensor_data`. Dashboard query latest/history qua Sensor API, khong doc Influx truc tiep.

### 14.2 PostgreSQL/Supabase

Cac bang chinh:

| Bang | Vai tro |
|---|---|
| `users` | User Google OAuth, role admin/technician/viewer |
| `audit_log` | Lich su thao tac |
| `detection_events` | Metadata anh va ket qua AI |
| `push_subscriptions` | Web Push subscriptions |
| `device_config` | Ten thiet bi, relay channels, automation, MQTT config |
| `relay_schedule` | Lich bat/tat relay |
| `alert_config` | Nguong canh bao |

### 14.3 MinIO

Luu object anh camera. Bucket khong can public-read vi anh duoc stream qua Vision API signed URL.

### 14.4 Redis

Auth Service dung Redis cho refresh token/session cache.

## 15. Bao Mat Theo Lop

| Lop | Co che |
|---|---|
| WiFi | WPA/WPA2 cua mang cuc bo |
| MQTT device/backend | MQTT TLS 8883, username/password, ACL |
| MQTT dashboard | WSS `/mqtt`, dashboard_client read-only |
| HTTP API | HTTPS, JWT Bearer, RBAC |
| Image URL | Signed URL HMAC, expiry |
| Web Push | VAPID + subscription keys |
| DB PostgreSQL | SSL verify-full theo env |
| MinIO | Credential noi bo, khong public bucket |

Luu y ve ma hoa:

- MQTT TLS/HTTPS bao ve tren duong truyen.
- Payload JSON/JPEG khong duoc ma hoa rieng o tang ung dung.
- Neu can bao mat manh hon nua, co the them chu ky HMAC tren payload device hoac encrypt application-level, nhung repo hien tai chua lam viec nay.

## 16. Cac Luong Du Lieu Chinh

### 16.1 Sensor Realtime

```text
DHT11/DS18B20/ADC
  -> ESP32 doc gia tri
  -> ArduinoJson serialize JSON
  -> MQTT TLS topic cuaLot/{device}/sensor/...
  -> Mosquitto
  -> Sensor Service subscribe
  -> validate
  -> InfluxDB
  -> Dashboard REST latest/history
  -> Dashboard MQTT realtime
```

### 16.2 Camera/AI

```text
OV2640
  -> ESP32-CAM capture JPEG
  -> MQTT camera/image hoac HTTPS upload
  -> Vision Service
  -> AI detector
  -> MinIO image + thumbnail
  -> PostgreSQL detection_events
  -> Dashboard Vision/CameraFeed
  -> neu molting thi MQTT alert + Web Push
```

### 16.3 Dieu Khien Relay

```text
User bam button Dashboard
  -> REST /api/v1/control/{device}/relay
  -> JWT + RBAC
  -> Device Control Service publish MQTT control/relay
  -> ESP32 subscribe va set GPIO
  -> ESP32 publish status + ACK
  -> Backend tra acknowledged
  -> Dashboard cap nhat UI
```

### 16.4 Offline/LWT

```text
ESP32 connect MQTT, dang ky LWT offline
  -> neu mat dien/WiFi/treo
  -> broker khong nhan packet trong ~1.5 * keepalive
  -> broker publish retained status offline
  -> Sensor Service/Dashboard nhan offline
  -> tao alert/Web Push
```

## 17. Cac Diem Can Nho Khi Debug

1. Camera Feed khong load anh thuong do `device_id` khong khop hoac Vision DB chua co event cho device do.
2. MQTT `sent/publish OK` tren firmware khong dong nghia Sensor Service da validate va ghi DB; payload co the bi range check fail.
3. MQTT TLS ma hoa duong truyen, nhung broker va service van doc payload sau khi giai TLS.
4. Dashboard realtime dung MQTT WebSocket, lich su dung REST/Influx.
5. `queued=true` cua control chi la da publish len broker; can `acknowledged=true` de biet firmware da xu ly.
6. DS18B20 12-bit can khoang 750 ms conversion; doc qua som co the sai/khong cap nhat.
7. Water sensor ADC can hieu chuan `WATER_LEVEL_RAW_MIN/MAX` theo cam bien va be thuc te.
8. LWT offline phu thuoc keepalive va broker, thuong la khoang `1.5 * keepalive`.
9. Web Push tren dien thoai phu thuoc quyen notification, HTTPS, OS policy va subscription con hop le.
10. Neu dung MQTT image, can chu y kich thuoc JPEG va buffer firmware.

## 18. File Nguon Lien Quan

| Phan | File |
|---|---|
| Firmware ESP32-CAM | `firmware/src/main.cpp`, `config.h`, `mqtt_client.cpp`, `camera.cpp`, `sensors.cpp` |
| Firmware DevKit integrated | `firmware/src/dht11_relay_mqtt.cpp` |
| MQTT broker | `mosquitto/mosquitto.conf`, `mosquitto/acl` |
| Sensor service | `services/sensor/main.py`, `mqtt_handler.py`, `mqtt_config.py`, `influx.py`, `push_service.py` |
| Vision service | `services/vision/main.py`, `mqtt_handler.py`, `storage.py`, `db.py`, `detector.py` |
| Device control | `services/device-control/main.py`, `control.py`, `db.py`, `schemas.py` |
| Dashboard MQTT | `dashboard/src/services/mqtt.js`, `dashboard/src/hooks/useMqtt.js` |
| Dashboard Camera | `dashboard/src/components/CameraFeed.jsx`, `dashboard/src/pages/Vision.jsx` |
| Nginx | `nginx/nginx.conf`, `nginx/routes.conf` |
| DB schema | `scripts/init_db.sql` |
| Web Push | `dashboard/public/sw.js`, `dashboard/src/services/pushNotifications.js`, `docs/WEB_PUSH.md` |

## 19. Ket Luan Ngan Gon

He thong khong gui du lieu cam bien bang HTTP polling tu thiet bi. Thiet bi day du lieu len MQTT TLS theo topic co `device_id`. Backend subscribe MQTT, validate, ghi database va tao alert. Dashboard vua xem realtime bang MQTT WebSocket vua query lich su bang REST API. Camera di qua MQTT binary JPEG hoac HTTPS upload, Vision Service xu ly AI va luu anh trong MinIO. Bao mat chinh nam o TLS, username/password MQTT, ACL, JWT/RBAC, signed image URL va VAPID/Web Push.
