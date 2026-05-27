/**
 * @nhom     : cuaLot-system / Firmware / ESP32 DevKit V1
 * @chucnang : Firmware tích hợp DHT11 + Relay + DS18B20 + Water Sensor + MQTT
 *             - Đọc DHT11 (GPIO4) → publish sensor data mỗi 10s
 *             - Đọc DS18B20 (GPIO19) → publish nhiệt độ nước mỗi 10s
 *             - Đọc Water Sensor analog (GPIO35/D35) → publish mức nước mỗi 10s
 *             - Relay 1 kênh (GPIO5, kích mức cao) → subscribe lệnh từ Dashboard
 *             - Subscribe topic: cuaLot/{device_id}/control/relay
 *             - Lệnh JSON: {"channel":1,"state":"on"} hoặc {"channel":1,"state":"off"}
 *             - Publish status mỗi 60s
 * @input    : DHT11 GPIO4, DS18B20 GPIO19, Water Sensor GPIO35, Relay GPIO5
 * @output   : MQTT JSON sensor + relay state
 * @lienquan : platformio.ini, secrets.h, Dashboard, Device Control Service
 * @alias    : dht11, relay, mqtt, wifi, dashboard, control
 */

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <time.h>
#include "certs.h"

// ── WiFi (từ secrets.h) ─────────────────────────────────────
#include "secrets.h"
#define WIFI_SSID       SECRET_WIFI_SSID
#define WIFI_PASS       SECRET_WIFI_PASS
#define WIFI_TIMEOUT_MS 20000

// ── MQTT ─────────────────────────────────────────────────────
#ifndef SECRET_MQTT_PASSWORD_ESP32_DEVKIT
#define SECRET_MQTT_PASSWORD_ESP32_DEVKIT SECRET_MQTT_PASSWORD
#endif

#define MQTT_HOST       "nghiadev.click"
#define MQTT_PORT       8883
#define MQTT_USER       MQTT_CLIENT_ID
#define MQTT_PASS       SECRET_MQTT_PASSWORD_ESP32_DEVKIT
#define MQTT_CLIENT_ID  "esp32_devkit_001"
#define MQTT_RECONNECT_MS 5000

#define NTP_SERVER_1    "pool.ntp.org"
#define NTP_SERVER_2    "time.google.com"
#define NTP_TIMEOUT_MS  15000

// ── Device ID & Topics ──────────────────────────────────────
#define DEVICE_ID         "esp32_devkit_001"
#define TOPIC_DHT11       "cuaLot/" DEVICE_ID "/sensor/dht11"
#define TOPIC_WATER_TEMP  "cuaLot/" DEVICE_ID "/sensor/water"
#define TOPIC_WATER_LEVEL "cuaLot/" DEVICE_ID "/sensor/water_level"
#define TOPIC_STATUS      "cuaLot/" DEVICE_ID "/status"
#define TOPIC_CTRL_RELAY  "cuaLot/" DEVICE_ID "/control/relay"

// ── DHT11 ────────────────────────────────────────────────────
#define DHT_PIN   4
#define DHT_TYPE  DHT11

// ── DS18B20 — nhiệt độ nước ──────────────────────────────────
#define DS18B20_PIN 19  // GPIO19 (D19)

// ── Water Sensor — mức nước analog ───────────────────────────
#define WATER_SENSOR_PIN      35    // GPIO35 (D35, ADC1 input-only)
#define WATER_LEVEL_RAW_MIN   300   // Giá trị khô/tối thiểu, chỉnh sau khi hiệu chuẩn
#define WATER_LEVEL_RAW_MAX   2400  // Giá trị đầy/tối đa, chỉnh sau khi hiệu chuẩn
#define WATER_LEVEL_LOW_PCT   20
#define WATER_LEVEL_HIGH_PCT  85

// ── Relay (1 kênh, kích mức cao) ─────────────────────────────
#define RELAY_PIN     5     // GPIO5 (D5)
#define RELAY_ON      HIGH  // Kích mức cao = bật
#define RELAY_OFF     LOW   // Mức thấp = tắt

// ── Chu kỳ (giây) ───────────────────────────────────────────
#define SENSOR_INTERVAL_SEC  10
#define STATUS_INTERVAL_SEC  60

// ── Đối tượng ────────────────────────────────────────────────
WiFiClientSecure wifiClient;
PubSubClient mqtt(wifiClient);
DHT dht(DHT_PIN, DHT_TYPE);
OneWire oneWire(DS18B20_PIN);
DallasTemperature ds18b20(&oneWire);

// Biến thời gian
unsigned long lastSensorTime = 0;
unsigned long lastStatusTime = 0;
unsigned long readCount = 0;

// Trạng thái relay
bool relayState = false;
bool tlsTimeReady = false;

// ── Forward declarations ─────────────────────────────────────
void mqtt_callback(char* topic, byte* payload, unsigned int length);
bool mqtt_publish_status();
bool mqtt_publish_water_temp(float tempWater);
bool mqtt_publish_water_level(int rawValue, int percent, const char* state);
void mqtt_publish_ack(const char* originalPayload, const char* command, bool ok, const char* error = nullptr);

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
// WiFi
// ==============================================================
void wifi_connect() {
  Serial.printf("[WiFi] Đang kết nối SSID: %s\n", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
    if (millis() - start > WIFI_TIMEOUT_MS) {
      Serial.println("\n[WiFi] Timeout — restart...");
      ESP.restart();
    }
  }
  Serial.printf("\n[WiFi] OK — IP: %s\n", WiFi.localIP().toString().c_str());
}

// ==============================================================
// Relay — bật/tắt
// ==============================================================
void relay_set(bool state) {
  relayState = state;
  digitalWrite(RELAY_PIN, state ? RELAY_ON : RELAY_OFF);
  Serial.printf("[Relay] %s — GPIO%d = %s\n",
                state ? "BẬT" : "TẮT", RELAY_PIN, state ? "HIGH" : "LOW");
}

// ==============================================================
// Relay — xử lý lệnh JSON từ MQTT
// Format: {"channel":1,"state":"on"} hoặc {"channel":1,"state":"off"}
// ==============================================================
void relay_handle_command(const char* payload) {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, payload);

  if (err) {
    Serial.printf("[Relay] JSON parse lỗi: %s\n", err.c_str());
    mqtt_publish_ack(payload, "relay", false, "json_parse_error");
    return;
  }

  // Lấy state
  const char* stateStr = doc["state"] | "";

  if (strcmp(stateStr, "on") == 0 || strcmp(stateStr, "1") == 0) {
    relay_set(true);
  } else if (strcmp(stateStr, "off") == 0 || strcmp(stateStr, "0") == 0) {
    relay_set(false);
  } else {
    Serial.printf("[Relay] State không hợp lệ: %s\n", stateStr);
    mqtt_publish_ack(payload, "relay", false, "invalid_state");
    return;
  }

  // Gửi status ngay sau khi đổi trạng thái relay
  mqtt_publish_status();
  mqtt_publish_ack(payload, "relay", true);
}

// ==============================================================
// MQTT Callback — nhận lệnh từ server
// ==============================================================
void mqtt_callback(char* topic, byte* payload, unsigned int length) {
  // Convert sang null-terminated string
  char msg[length + 1];
  memcpy(msg, payload, length);
  msg[length] = '\0';

  Serial.printf("[MQTT] Nhận: %s → %s\n", topic, msg);

  // Dispatch theo topic
  if (strstr(topic, "/control/relay")) {
    relay_handle_command(msg);
  }
}

// ==============================================================
// MQTT — kết nối
// ==============================================================
bool mqtt_connect() {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[MQTT] Bỏ qua connect — WiFi chưa kết nối");
    return false;
  }

  mqtt_sync_time();

  Serial.printf("[MQTT] Đang kết nối %s:%d...\n", MQTT_HOST, MQTT_PORT);

  // LWT
  String lwtPayload = "{\"online\":false,\"device_id\":\"" DEVICE_ID "\"}";

  bool ok = mqtt.connect(
    MQTT_CLIENT_ID, MQTT_USER, MQTT_PASS,
    TOPIC_STATUS, 1, true, lwtPayload.c_str()
  );

  if (ok) {
    Serial.println("[MQTT] Kết nối thành công!");

    // Subscribe topic điều khiển relay
    mqtt.subscribe(TOPIC_CTRL_RELAY, 1);
    Serial.printf("[MQTT] Subscribed → %s\n", TOPIC_CTRL_RELAY);

    mqtt_publish_status();
  } else {
    Serial.printf("[MQTT] Thất bại — rc=%d\n", mqtt.state());
  }
  return ok;
}

// ==============================================================
// MQTT — duy trì kết nối
// ==============================================================
void mqtt_loop() {
  if (WiFi.status() != WL_CONNECTED) {
    if (mqtt.connected()) mqtt.disconnect();
    return;
  }

  if (!mqtt.connected()) {
    static unsigned long lastAttempt = 0;
    if (millis() - lastAttempt > MQTT_RECONNECT_MS) {
      lastAttempt = millis();
      mqtt_connect();
    }
  } else {
    mqtt.loop();
  }
}

// ==============================================================
// Publish DHT11
// ==============================================================
bool mqtt_publish_dht11(float temp, float humidity) {
  if (!mqtt.connected()) return false;

  JsonDocument doc;
  doc["temp_air"]  = roundf(temp * 10.0f) / 10.0f;
  doc["humidity"]  = roundf(humidity * 10.0f) / 10.0f;
  doc["ts"]        = millis() / 1000;
  doc["device_id"] = DEVICE_ID;

  char buffer[128];
  serializeJson(doc, buffer);

  bool ok = mqtt.publish(TOPIC_DHT11, buffer, false);
  if (ok) Serial.printf("[MQTT] DHT11 → %s\n", buffer);
  return ok;
}

// ==============================================================
// Publish DS18B20
// ==============================================================
bool mqtt_publish_water_temp(float tempWater) {
  if (!mqtt.connected()) return false;

  JsonDocument doc;
  doc["temp_water"] = roundf(tempWater * 100.0f) / 100.0f;
  doc["ts"]         = millis() / 1000;
  doc["device_id"]  = DEVICE_ID;

  char buffer[128];
  serializeJson(doc, buffer);

  bool ok = mqtt.publish(TOPIC_WATER_TEMP, buffer, false);
  if (ok) Serial.printf("[MQTT] DS18B20 → %s\n", buffer);
  return ok;
}

// ==============================================================
// Water Sensor — đọc analog và quy đổi ra %
// ==============================================================
int water_level_percent_from_raw(int rawValue) {
  int pct = map(rawValue, WATER_LEVEL_RAW_MIN, WATER_LEVEL_RAW_MAX, 0, 100);
  return constrain(pct, 0, 100);
}

const char* water_level_state_from_percent(int percent) {
  if (percent <= WATER_LEVEL_LOW_PCT) return "low";
  if (percent >= WATER_LEVEL_HIGH_PCT) return "high";
  return "normal";
}

bool mqtt_publish_water_level(int rawValue, int percent, const char* state) {
  if (!mqtt.connected()) return false;

  JsonDocument doc;
  doc["water_level_raw"]     = rawValue;
  doc["water_level_percent"] = percent;
  doc["water_state"]         = state;
  doc["min_raw"]             = WATER_LEVEL_RAW_MIN;
  doc["max_raw"]             = WATER_LEVEL_RAW_MAX;
  doc["ts"]                  = millis() / 1000;
  doc["device_id"]           = DEVICE_ID;

  char buffer[192];
  serializeJson(doc, buffer);

  bool ok = mqtt.publish(TOPIC_WATER_LEVEL, buffer, false);
  if (ok) Serial.printf("[MQTT] Water level → %s\n", buffer);
  return ok;
}

void mqtt_publish_ack(const char* originalPayload, const char* command, bool ok, const char* error) {
  if (!mqtt.connected()) return;

  JsonDocument input;
  DeserializationError inputErr = deserializeJson(input, originalPayload);
  const char* commandId = input["command_id"] | nullptr;
  if (inputErr || commandId == nullptr) return;

  String ackTopic = String("cuaLot/") + DEVICE_ID + "/ack/" + commandId;

  JsonDocument doc;
  doc["command_id"] = commandId;
  doc["device_id"] = DEVICE_ID;
  doc["command"] = command;
  doc["ok"] = ok;
  doc["ts"] = millis() / 1000;
  if (error != nullptr) doc["error"] = error;

  char buffer[256];
  serializeJson(doc, buffer);
  mqtt.publish(ackTopic.c_str(), buffer, false);
  Serial.printf("[MQTT] ACK → %s: %s\n", ackTopic.c_str(), buffer);
}

// ==============================================================
// Publish Status (bao gồm trạng thái relay)
// ==============================================================
bool mqtt_publish_status() {
  if (!mqtt.connected()) return false;

  JsonDocument doc;
  doc["online"]    = true;
  doc["device_id"] = DEVICE_ID;
  doc["wifi_rssi"] = WiFi.RSSI();
  doc["uptime"]    = millis() / 1000;
  doc["heap"]      = ESP.getFreeHeap();

  // Trạng thái relay — tương thích với dashboard (4 kênh)
  JsonObject relays = doc["relays"].to<JsonObject>();
  relays["r1"] = relayState;   // Kênh 1 = relay thật (GPIO5)
  relays["r2"] = false;        // Không có
  relays["r3"] = false;        // Không có
  relays["r4"] = false;        // Không có

  char buffer[256];
  serializeJson(doc, buffer);

  return mqtt.publish(TOPIC_STATUS, buffer, true);
}

// ==============================================================
// setup()
// ==============================================================
void setup() {
  Serial.begin(115200);
  delay(1000);

  Serial.println();
  Serial.println("==============================================");
  Serial.println("  cuaLot — DevKit Sensors + Relay + MQTT");
  Serial.println("  Board : ESP32 DevKit V1");
  Serial.printf("  Device: %s\n", DEVICE_ID);
  Serial.printf("  DHT11 : GPIO%d\n", DHT_PIN);
  Serial.printf("  DS18B20: GPIO%d / D19\n", DS18B20_PIN);
  Serial.printf("  Water : GPIO%d / D35 (analog, ADC1)\n", WATER_SENSOR_PIN);
  Serial.printf("  Relay : GPIO%d (Active HIGH)\n", RELAY_PIN);
  Serial.printf("  MQTT  : %s:%d\n", MQTT_HOST, MQTT_PORT);
  Serial.println("==============================================");
  Serial.println();

  // Khởi tạo relay — tắt khi boot
  pinMode(RELAY_PIN, OUTPUT);
  digitalWrite(RELAY_PIN, RELAY_OFF);
  Serial.println("[Relay] GPIO5 khởi tạo — TẮT");

  // Khởi tạo DHT11
  dht.begin();
  Serial.println("[DHT11] Khởi tạo OK");
  delay(2000);

  // Khởi tạo DS18B20
  ds18b20.begin();
  ds18b20.setResolution(12);
  Serial.printf("[DS18B20] Phát hiện %d cảm biến\n", ds18b20.getDeviceCount());

  // Khởi tạo Water Sensor
  pinMode(WATER_SENSOR_PIN, INPUT);
  analogReadResolution(12);
  analogSetPinAttenuation(WATER_SENSOR_PIN, ADC_11db);
  Serial.println("[Water] GPIO35 analog khởi tạo OK");

  // WiFi
  wifi_connect();

  // MQTT
  wifiClient.setCACert(ISRG_ROOT_X1_CA);
  wifiClient.setHandshakeTimeout(15);
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(mqtt_callback);
  mqtt.setBufferSize(512);
  mqtt.setKeepAlive(60);
  mqtt_connect();

  Serial.println("[Main] Setup hoàn tất — chờ lệnh từ Dashboard");
}

// ==============================================================
// loop()
// ==============================================================
void loop() {
  unsigned long now = millis();

  // Duy trì MQTT + nhận lệnh
  mqtt_loop();

  // ── Đọc DHT11 + DS18B20 + Water Sensor + publish ──────────
  if (now - lastSensorTime >= (unsigned long)SENSOR_INTERVAL_SEC * 1000) {
    lastSensorTime = now;
    readCount++;

    float temp     = dht.readTemperature();
    float humidity = dht.readHumidity();

    if (isnan(temp) || isnan(humidity)) {
      Serial.printf("[#%lu] Lỗi đọc DHT11\n", readCount);
    } else {
      Serial.printf("[#%lu] Nhiệt: %.1f°C | Ẩm: %.1f%%\n",
                    readCount, temp, humidity);
      mqtt_publish_dht11(temp, humidity);
    }

    ds18b20.requestTemperatures();
    float tempWater = ds18b20.getTempCByIndex(0);
    if (tempWater == DEVICE_DISCONNECTED_C || tempWater == -127.0f || tempWater < 0.0f || tempWater > 80.0f) {
      Serial.printf("[#%lu] Lỗi đọc DS18B20: %.2f°C\n", readCount, tempWater);
    } else {
      Serial.printf("[#%lu] Nhiệt nước DS18B20: %.2f°C\n", readCount, tempWater);
      mqtt_publish_water_temp(tempWater);
    }

    int waterRaw = analogRead(WATER_SENSOR_PIN);
    int waterPct = water_level_percent_from_raw(waterRaw);
    const char* waterState = water_level_state_from_percent(waterPct);

    Serial.printf("[#%lu] Mực nước: raw=%d | %d%% | %s\n",
                  readCount, waterRaw, waterPct, waterState);
    mqtt_publish_water_level(waterRaw, waterPct, waterState);
  }

  // ── Publish status ─────────────────────────────────────────
  if (now - lastStatusTime >= (unsigned long)STATUS_INTERVAL_SEC * 1000) {
    lastStatusTime = now;
    mqtt_publish_status();
  }

  // ── Kiểm tra WiFi ─────────────────────────────────────────
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[WiFi] Mất kết nối — reconnect...");
    WiFi.reconnect();
    delay(2000);
  }

  delay(10);
}
