/**
 * @nhom     : cuaLot-system / Firmware / ESP32 DevKit V1
 * @chucnang : Đọc DHT11 → publish MQTT lên server
 *             - Kết nối WiFi (credentials từ secrets.h)
 *             - Kết nối MQTT Broker qua TLS (nghiadev.click:8883)
 *             - Publish JSON lên topic cuaLot/{device_id}/sensor/dht11
 *             - Publish status lên topic cuaLot/{device_id}/status
 *             - Không có camera, relay, IR LED, DS18B20
 * @input    : DHT11 GPIO4 (D4)
 * @output   : MQTT JSON — {"temp_air": xx.x, "humidity": xx.x, "ts": xxx}
 * @lienquan : platformio.ini (env:esp32_dht11_mqtt), secrets.h
 * @alias    : dht11, mqtt, wifi, devkit, sensor
 */

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <time.h>
#include "certs.h"

// ── Cấu hình WiFi (từ secrets.h) ────────────────────────────
#include "secrets.h"
#define WIFI_SSID       SECRET_WIFI_SSID
#define WIFI_PASS       SECRET_WIFI_PASS
#define WIFI_TIMEOUT_MS 20000  // 20 giây timeout

// ── Cấu hình MQTT ───────────────────────────────────────────
#ifndef SECRET_MQTT_PASSWORD_ESP32_DEVKIT
#define SECRET_MQTT_PASSWORD_ESP32_DEVKIT SECRET_MQTT_PASSWORD
#endif

#define MQTT_HOST       "nghiadev.click"
#define MQTT_PORT       8883
#define MQTT_USER       MQTT_CLIENT_ID
#define MQTT_PASS       SECRET_MQTT_PASSWORD_ESP32_DEVKIT
#define MQTT_CLIENT_ID  "esp32_devkit_001"  // Unique ID cho board này
#define MQTT_RECONNECT_MS 5000

#define NTP_SERVER_1    "pool.ntp.org"
#define NTP_SERVER_2    "time.google.com"
#define NTP_TIMEOUT_MS  15000

// ── MQTT Topics ──────────────────────────────────────────────
#define DEVICE_ID       "esp32_devkit_001"
#define TOPIC_DHT11     "cuaLot/" DEVICE_ID "/sensor/dht11"
#define TOPIC_STATUS    "cuaLot/" DEVICE_ID "/status"

// ── Cấu hình DHT11 ──────────────────────────────────────────
#define DHT_PIN   4       // GPIO4 (D4)
#define DHT_TYPE  DHT11

// ── Chu kỳ (giây) ───────────────────────────────────────────
#define SENSOR_INTERVAL_SEC  10   // Đọc + publish mỗi 10 giây
#define STATUS_INTERVAL_SEC  60   // Gửi status mỗi 60 giây

// ── Đối tượng toàn cục ──────────────────────────────────────
WiFiClientSecure wifiClient;
PubSubClient mqtt(wifiClient);
DHT dht(DHT_PIN, DHT_TYPE);

// Biến thời gian
unsigned long lastSensorTime = 0;
unsigned long lastStatusTime = 0;
unsigned long readCount = 0;
bool tlsTimeReady = false;

// ==============================================================
// WiFi — kết nối blocking
// ==============================================================
void wifi_connect() {
  Serial.printf("[WiFi] Đang kết nối SSID: %s\n", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");

    // Timeout → restart
    if (millis() - start > WIFI_TIMEOUT_MS) {
      Serial.println("\n[WiFi] Timeout — restart ESP32...");
      ESP.restart();
    }
  }

  Serial.printf("\n[WiFi] OK — IP: %s\n", WiFi.localIP().toString().c_str());
  Serial.printf("[WiFi] RSSI: %d dBm\n", WiFi.RSSI());
}

// Forward declaration (khai báo trước)
bool mqtt_publish_status();

bool mqtt_sync_time() {
  if (tlsTimeReady) return true;

  Serial.println("[TLS] Đồng bộ thời gian NTP...");
  configTime(0, 0, NTP_SERVER_1, NTP_SERVER_2);

  unsigned long start = millis();
  time_t nowTs = time(nullptr);
  while (nowTs < 1700000000 && millis() - start < NTP_TIMEOUT_MS) {
    delay(250);
    Serial.print(".");
    nowTs = time(nullptr);
  }
  Serial.println();

  tlsTimeReady = nowTs >= 1700000000;
  if (!tlsTimeReady) {
    Serial.println("[TLS] Không đồng bộ được thời gian — MQTT TLS có thể thất bại");
  }
  return tlsTimeReady;
}

// ==============================================================
// MQTT — kết nối với Last Will Testament
// ==============================================================
bool mqtt_connect() {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[MQTT] Bỏ qua connect — WiFi chưa kết nối");
    return false;
  }

  mqtt_sync_time();

  Serial.printf("[MQTT] Đang kết nối %s:%d...\n", MQTT_HOST, MQTT_PORT);

  // LWT — thông báo offline khi mất kết nối đột ngột
  String lwtPayload = "{\"online\":false,\"device_id\":\"" DEVICE_ID "\"}";

  bool ok = mqtt.connect(
    MQTT_CLIENT_ID,
    MQTT_USER,
    MQTT_PASS,
    TOPIC_STATUS,     // LWT topic
    1,                // QoS 1
    true,             // Retain
    lwtPayload.c_str()
  );

  if (ok) {
    Serial.println("[MQTT] Kết nối thành công!");
    // Gửi status online ngay
    mqtt_publish_status();
  } else {
    Serial.printf("[MQTT] Thất bại — rc=%d\n", mqtt.state());
  }

  return ok;
}

// ==============================================================
// MQTT — duy trì kết nối (gọi trong loop)
// ==============================================================
void mqtt_loop() {
  if (WiFi.status() != WL_CONNECTED) {
    if (mqtt.connected()) mqtt.disconnect();
    return;
  }

  if (!mqtt.connected()) {
    static unsigned long lastAttempt = 0;
    unsigned long now = millis();
    if (now - lastAttempt > MQTT_RECONNECT_MS) {
      lastAttempt = now;
      Serial.println("[MQTT] Mất kết nối — thử lại...");
      mqtt_connect();
    }
  } else {
    mqtt.loop();
  }
}

// ==============================================================
// Publish DHT11 data
// ==============================================================
bool mqtt_publish_dht11(float temp, float humidity) {
  if (!mqtt.connected()) return false;

  // Tạo JSON payload
  JsonDocument doc;
  doc["temp_air"]  = roundf(temp * 10.0f) / 10.0f;      // Làm tròn 1 chữ số
  doc["humidity"]  = roundf(humidity * 10.0f) / 10.0f;
  doc["ts"]        = millis() / 1000;                     // Uptime (giây)
  doc["device_id"] = DEVICE_ID;

  char buffer[128];
  serializeJson(doc, buffer);

  bool ok = mqtt.publish(TOPIC_DHT11, buffer, false);
  if (ok) {
    Serial.printf("[MQTT] Publish OK → %s\n", buffer);
  } else {
    Serial.println("[MQTT] Publish thất bại!");
  }
  return ok;
}

// ==============================================================
// Publish status
// ==============================================================
bool mqtt_publish_status() {
  if (!mqtt.connected()) return false;

  JsonDocument doc;
  doc["online"]    = true;
  doc["device_id"] = DEVICE_ID;
  doc["wifi_rssi"] = WiFi.RSSI();
  doc["uptime"]    = millis() / 1000;
  doc["heap"]      = ESP.getFreeHeap();

  char buffer[128];
  serializeJson(doc, buffer);

  return mqtt.publish(TOPIC_STATUS, buffer, true);  // Retain = true
}

// ==============================================================
// setup()
// ==============================================================
void setup() {
  Serial.begin(115200);
  delay(1000);

  Serial.println();
  Serial.println("==============================================");
  Serial.println("  cuaLot — DHT11 + MQTT");
  Serial.println("  Board : ESP32 DevKit V1");
  Serial.printf("  Device: %s\n", DEVICE_ID);
  Serial.printf("  DHT11 : GPIO%d\n", DHT_PIN);
  Serial.printf("  MQTT  : %s:%d\n", MQTT_HOST, MQTT_PORT);
  Serial.printf("  Topic : %s\n", TOPIC_DHT11);
  Serial.println("==============================================");
  Serial.println();

  // Khởi tạo DHT11
  dht.begin();
  Serial.println("[DHT11] Khởi tạo OK — warm-up 2 giây...");
  delay(2000);

  // Kết nối WiFi
  wifi_connect();

  // Kết nối MQTT
  wifiClient.setCACert(ISRG_ROOT_X1_CA);
  wifiClient.setHandshakeTimeout(15);
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setBufferSize(512);  // Đủ cho JSON nhỏ
  mqtt.setKeepAlive(60);
  mqtt_connect();

  Serial.println("[Main] Setup hoàn tất — bắt đầu vòng lặp chính");
}

// ==============================================================
// loop()
// ==============================================================
void loop() {
  unsigned long now = millis();

  // Duy trì MQTT
  mqtt_loop();

  // ── Đọc DHT11 + publish theo chu kỳ ───────────────────────
  if (now - lastSensorTime >= (unsigned long)SENSOR_INTERVAL_SEC * 1000) {
    lastSensorTime = now;
    readCount++;

    float temp     = dht.readTemperature();
    float humidity = dht.readHumidity();

    if (isnan(temp) || isnan(humidity)) {
      Serial.printf("[#%lu] ❌ Lỗi đọc DHT11\n", readCount);
    } else {
      Serial.printf("[#%lu] ✅ Nhiệt độ: %.1f°C | Độ ẩm: %.1f%%\n",
                    readCount, temp, humidity);
      mqtt_publish_dht11(temp, humidity);
    }
  }

  // ── Publish status theo chu kỳ ─────────────────────────────
  if (now - lastStatusTime >= (unsigned long)STATUS_INTERVAL_SEC * 1000) {
    lastStatusTime = now;
    mqtt_publish_status();
    Serial.printf("[Status] RSSI: %d dBm | Heap: %lu bytes\n",
                  WiFi.RSSI(), (unsigned long)ESP.getFreeHeap());
  }

  // ── Kiểm tra WiFi ─────────────────────────────────────────
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[WiFi] Mất kết nối — đang reconnect...");
    WiFi.reconnect();
    delay(2000);
  }

  delay(10);  // Tránh watchdog trigger
}
