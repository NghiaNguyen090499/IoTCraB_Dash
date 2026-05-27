/**
 * @nhom     : cuaLot-system / Firmware / ESP32-CAM
 * @chucnang : File cấu hình tập trung — WiFi, MQTT, GPIO, interval
 *             THAY THẾ giá trị placeholder trước khi nạp firmware
 *             Hoặc dùng NVS để lưu động qua Serial/BLE provisioning
 * @lienquan : src/main.cpp, src/mqtt_client.cpp, src/relay.cpp
 * @alias    : config, settings, credentials, gpio
 */

#pragma once

#include <Arduino.h>
#include "secrets.h"

// ==============================================================
// WiFi — cấu hình thật nằm trong secrets.h
// ==============================================================
#define WIFI_SSID       SECRET_WIFI_SSID
#define WIFI_PASS       SECRET_WIFI_PASS
#define WIFI_TIMEOUT_MS 20000   // 20 giây timeout kết nối WiFi

// ==============================================================
// MQTT Broker
// ==============================================================
#ifndef SECRET_MQTT_PASSWORD_ESP32CAM
#define SECRET_MQTT_PASSWORD_ESP32CAM SECRET_MQTT_PASSWORD
#endif

#define MQTT_BROKER_HOST    "nghiadev.click"  // Domain phải khớp chứng chỉ TLS
#define MQTT_BROKER_PORT    8883
#define MQTT_TLS_ENABLED    1
#define MQTT_USERNAME       MQTT_CLIENT_ID
#define MQTT_PASSWORD       SECRET_MQTT_PASSWORD_ESP32CAM
#define MQTT_CLIENT_ID      "esp32cam_001"   // Unique per device
#define MQTT_QOS_SENSOR     1                // QoS 1 cho subscribe control
#define MQTT_QOS_IMAGE      0                // QoS 0 cho ảnh (size lớn)
#define MQTT_RECONNECT_MS   5000             // 5 giây thử kết nối lại
#define MQTT_KEEPALIVE_SEC  10               // Broker phát LWT sau khoảng 10-15 giây nếu mất kết nối

// TLS cần thời gian đúng để kiểm tra hạn chứng chỉ
#define NTP_SERVER_1        "pool.ntp.org"
#define NTP_SERVER_2        "time.google.com"
#define NTP_TIMEOUT_MS      15000

// ==============================================================
// Vision HTTP Upload
// ==============================================================
#define VISION_UPLOAD_URL   "https://nghiadev.click/api/v1/vision/upload/" DEVICE_ID
#define VISION_UPLOAD_TOKEN SECRET_VISION_UPLOAD_TOKEN

// ==============================================================
// MQTT Topics — Prefix theo device_id
// ==============================================================
#define DEVICE_ID           "esp32cam_001"   // Phải khớp với MQTT_CLIENT_ID
#define TOPIC_PREFIX        "cuaLot/" DEVICE_ID

// Publish topics (ESP32 → Server)
#define TOPIC_SENSOR_DHT11  TOPIC_PREFIX "/sensor/dht11"
#define TOPIC_SENSOR_WATER  TOPIC_PREFIX "/sensor/water"
#define TOPIC_CAMERA_IMAGE  TOPIC_PREFIX "/camera/image"
#define TOPIC_STATUS        TOPIC_PREFIX "/status"

// Subscribe topics (Server → ESP32)
#define TOPIC_CTRL_RELAY    TOPIC_PREFIX "/control/relay"
#define TOPIC_CTRL_IR       TOPIC_PREFIX "/control/ir"
#define TOPIC_CTRL_CAMERA   TOPIC_PREFIX "/control/camera"
#define TOPIC_CTRL_CONFIG   TOPIC_PREFIX "/control/config"
#define TOPIC_CTRL_INTERVAL TOPIC_PREFIX "/control/interval"
#define TOPIC_OTA_TRIGGER   TOPIC_PREFIX "/ota/trigger"

// ==============================================================
// GPIO Pin Mapping — AI-Thinker ESP32-CAM
// ==============================================================

// DHT11 — Nhiệt độ + Độ ẩm không khí
#define DHT11_PIN       13      // GPIO13 (tránh GPIO0, GPIO2 dùng cho boot/flash)
#define DHT_TYPE        DHT11

// DS18B20 — Nhiệt độ nước (cần 4.7kΩ pullup DATA–VCC)
#define DS18B20_PIN     12      // GPIO12 (OneWire bus)

// Relay 4 kênh (active LOW — relay bật khi GPIO = LOW)
#define RELAY_PIN_1     14      // Bơm khí
#define RELAY_PIN_2     15      // Đèn IR phụ
#define RELAY_PIN_3     16      // Bơm nước
#define RELAY_PIN_4     2       // Dự phòng (GPIO2 có LED onboard)
#define RELAY_ACTIVE_LEVEL LOW  // Active LOW relay module

// IR LED PWM
#define IR_LED_PIN      4       // GPIO4 — Flash LED onboard AI-Thinker
#define IR_LED_CHANNEL  0       // LEDC channel
#define IR_LED_FREQ     5000    // 5 kHz PWM
#define IR_LED_RES      8       // 8-bit resolution (0-255)

// ==============================================================
// Intervals (giây)
// ==============================================================
#define SENSOR_INTERVAL_SEC     10      // Đọc cảm biến mỗi 10 giây
#define CAMERA_INTERVAL_SEC     30      // Chụp ảnh mỗi 30 giây
#define STATUS_INTERVAL_SEC     60      // Gửi status mỗi 60 giây

// ==============================================================
// Camera Settings — OV2640
// ==============================================================
// FRAMESIZE_UXGA: 1600x1200 (~100-200KB JPEG) — chất lượng cao
// FRAMESIZE_SVGA:  800x600  (~30-70KB JPEG)  — nhanh hơn
// FRAMESIZE_QQVGA: 160x120  (~3-12KB JPEG)   — mức test an toàn cho ESP32-CAM
// FRAMESIZE_QVGA:  320x240  (~10-35KB JPEG)  — tăng sau khi MQTT ổn định
#define CAMERA_FRAMESIZE    FRAMESIZE_QQVGA
#define CAMERA_JPEG_QUALITY 35          // 10=cao nhất, 63=thấp nhất
#define CAMERA_BRIGHTNESS   0           // -2 đến 2

// ==============================================================
// Watchdog & Safety
// ==============================================================
#define WATCHDOG_TIMEOUT_SEC    30      // Reset nếu không feed trong 30 giây
#define SENSOR_TEMP_WATER_MIN   5.0f    // Giá trị hợp lệ tối thiểu (°C)
#define SENSOR_TEMP_WATER_MAX   50.0f   // Giá trị hợp lệ tối đa (°C)
#define SENSOR_HUMIDITY_MIN     0.0f
#define SENSOR_HUMIDITY_MAX     100.0f

// ==============================================================
// OTA
// ==============================================================
#define OTA_HOSTNAME        "cuaLot-" DEVICE_ID
#define OTA_PASSWORD        SECRET_OTA_PASSWORD
