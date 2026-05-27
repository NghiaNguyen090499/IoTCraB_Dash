/**
 * @nhom     : cuaLot-system / Firmware / ESP32-CAM
 * @chucnang : MQTT Client — kết nối broker, publish, subscribe, callback
 *             - Tự động reconnect khi mất kết nối
 *             - Dispatch message đến các module tương ứng
 *             - Publish JSON sensor data và binary image
 * @input    : WiFiClient, config từ config.h
 * @output   : void
 * @lienquan : src/config.h, src/relay.cpp, src/ir_led.cpp, src/main.cpp
 * @alias    : mqtt, pubsub, publish, subscribe, callback
 */

#include "mqtt_client.h"
#include "config.h"
#include "camera.h"
#include "relay.h"
#include "ir_led.h"
#include "certs.h"
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <math.h>
#include <time.h>

// WiFi và MQTT client objects
static WiFiClientSecure wifiClient;
static PubSubClient mqttClient(wifiClient);

static const uint32_t MQTT_MAX_PACKET_BYTES = 64 * 1024;

// Biến theo dõi thời gian reconnect
static unsigned long lastReconnectAttempt = 0;
static bool tlsTimeReady = false;
static uint16_t mqttKeepAliveSec = MQTT_KEEPALIVE_SEC;
static bool mqttReconnectRequested = false;

extern void app_set_camera_enabled(bool enabled);
extern void app_set_camera_interval_sec(int interval_sec);
extern void app_request_camera_capture();

static void mqtt_publish_ack(const char* originalPayload, const char* command, bool ok, const char* error = nullptr) {
    StaticJsonDocument<192> input;
    DeserializationError inputErr = deserializeJson(input, originalPayload);
    if (inputErr || !input["command_id"].is<const char*>()) {
        return;
    }

    const char* commandId = input["command_id"];
    String ackTopic = String(TOPIC_PREFIX) + "/ack/" + commandId;

    StaticJsonDocument<256> ack;
    ack["command_id"] = commandId;
    ack["device_id"] = DEVICE_ID;
    ack["command"] = command;
    ack["ok"] = ok;
    ack["ts"] = millis() / 1000;
    if (error != nullptr) ack["error"] = error;

    char buffer[256];
    serializeJson(ack, buffer);
    mqttClient.publish(ackTopic.c_str(), buffer, false);
    Serial.printf("[MQTT] ACK → %s: %s\n", ackTopic.c_str(), buffer);
}

static uint16_t mqtt_clamp_keepalive(int value) {
    if (value < 5) return 5;
    if (value > 300) return 300;
    return (uint16_t)value;
}

static void mqtt_load_runtime_config() {
    Preferences prefs;
    if (!prefs.begin("mqtt", true)) {
        mqttKeepAliveSec = MQTT_KEEPALIVE_SEC;
        return;
    }

    mqttKeepAliveSec = mqtt_clamp_keepalive(prefs.getUShort("keepalive", MQTT_KEEPALIVE_SEC));
    prefs.end();
}

static bool mqtt_save_keepalive(uint16_t keepaliveSec) {
    Preferences prefs;
    if (!prefs.begin("mqtt", false)) return false;
    prefs.putUShort("keepalive", keepaliveSec);
    prefs.end();
    return true;
}

static void mqtt_handle_config(const char* msg) {
    StaticJsonDocument<256> doc;
    DeserializationError err = deserializeJson(doc, msg);
    if (err) {
        Serial.printf("[MQTT] Config JSON lỗi: %s\n", err.c_str());
        return;
    }

    JsonVariant keepaliveValue = doc["lwt_keepalive_sec"];
    if (keepaliveValue.isNull() && doc["mqtt_config"].is<JsonObject>()) {
        keepaliveValue = doc["mqtt_config"]["lwt_keepalive_sec"];
    }
    if (!keepaliveValue.is<int>()) return;

    uint16_t nextKeepAlive = mqtt_clamp_keepalive(keepaliveValue.as<int>());
    if (nextKeepAlive == mqttKeepAliveSec) {
        Serial.printf("[MQTT] LWT keepalive giữ nguyên: %u giây\n", mqttKeepAliveSec);
        return;
    }

    mqttKeepAliveSec = nextKeepAlive;
    mqttClient.setKeepAlive(mqttKeepAliveSec);
    mqtt_save_keepalive(mqttKeepAliveSec);
    mqttReconnectRequested = true;

    Serial.printf("[MQTT] LWT keepalive -> %u giây, sẽ reconnect MQTT\n", mqttKeepAliveSec);
}

// ==============================================================
// Callback — nhận message từ subscribed topics
// ==============================================================
/**
 * Xử lý message MQTT nhận được
 * @input topic   (char*)   — tên topic
 * @input payload (byte*)   — dữ liệu nhận
 * @input length  (unsigned int) — độ dài payload
 */
static void mqtt_callback(char* topic, byte* payload, unsigned int length) {
    // Convert payload sang null-terminated string
    char msg[length + 1];
    memcpy(msg, payload, length);
    msg[length] = '\0';
    
    Serial.printf("[MQTT] Nhận topic: %s — payload: %s\n", topic, msg);
    
    // Dispatch theo topic
    if (strstr(topic, "/control/relay")) {
        // Lệnh điều khiển relay
        bool ok = relay_handle_command(msg);
        mqtt_publish_ack(msg, "relay", ok, ok ? nullptr : "relay_command_failed");
        
    } else if (strstr(topic, "/control/ir")) {
        // Lệnh điều chỉnh IR LED
        ir_led_handle_command(msg);

    } else if (strstr(topic, "/control/camera")) {
        StaticJsonDocument<256> doc;
        DeserializationError err = deserializeJson(doc, msg);
        if (err) {
            Serial.printf("[MQTT] Camera command JSON lỗi: %s\n", err.c_str());
            return;
        }

        if (doc["enabled"].is<bool>()) {
            app_set_camera_enabled(doc["enabled"].as<bool>());
        }

        if (doc["interval_sec"].is<int>()) {
            app_set_camera_interval_sec(doc["interval_sec"].as<int>());
        }

        const char* framesize = doc["framesize"] | nullptr;
        int quality = doc["quality"] | -1;
        if (framesize != nullptr || quality >= 0) {
            camera_apply_settings(framesize, quality);
        }

        if (doc["capture_now"] | false) {
            app_request_camera_capture();
        }

    } else if (strstr(topic, "/control/config")) {
        mqtt_handle_config(msg);
        
    } else if (strstr(topic, "/control/interval")) {
        // Cập nhật chu kỳ capture (lưu vào NVS)
        StaticJsonDocument<128> doc;
        deserializeJson(doc, msg);
        // TODO: Lưu vào NVS và cập nhật global intervals
        Serial.println("[MQTT] Cập nhật interval — cần restart để áp dụng");
        
    } else if (strstr(topic, "/ota/trigger")) {
        // Kích hoạt OTA update
        StaticJsonDocument<256> doc;
        deserializeJson(doc, msg);
        const char* url = doc["url"];
        if (url) {
            Serial.printf("[MQTT] OTA trigger — URL: %s\n", url);
            // TODO: Gọi HTTPUpdate.update(url)
        }
    }
}

/**
 * Đồng bộ thời gian trước khi TLS kiểm tra hạn chứng chỉ.
 */
static bool mqtt_sync_time() {
    if (tlsTimeReady) return true;

    Serial.println("[TLS] Đồng bộ thời gian NTP...");
    configTime(0, 0, NTP_SERVER_1, NTP_SERVER_2);

    unsigned long start = millis();
    time_t now = time(nullptr);
    while (now < 1700000000 && millis() - start < NTP_TIMEOUT_MS) {
        delay(250);
        Serial.print(".");
        now = time(nullptr);
    }
    Serial.println();

    tlsTimeReady = now >= 1700000000;
    if (!tlsTimeReady) {
        Serial.println("[TLS] Không đồng bộ được thời gian — MQTT TLS có thể thất bại");
    }
    return tlsTimeReady;
}

/**
 * Đăng ký subscribe các control topics
 */
static void mqtt_subscribe_all() {
    mqttClient.subscribe(TOPIC_CTRL_RELAY,    MQTT_QOS_SENSOR);
    mqttClient.subscribe(TOPIC_CTRL_IR,       MQTT_QOS_SENSOR);
    mqttClient.subscribe(TOPIC_CTRL_CAMERA,   MQTT_QOS_SENSOR);
    mqttClient.subscribe(TOPIC_CTRL_CONFIG,   MQTT_QOS_SENSOR);
    mqttClient.subscribe(TOPIC_CTRL_INTERVAL, MQTT_QOS_SENSOR);
    mqttClient.subscribe(TOPIC_OTA_TRIGGER,   MQTT_QOS_SENSOR);
    
    Serial.println("[MQTT] Đã subscribe tất cả control topics");
}

/**
 * Kết nối đến MQTT broker
 * @output bool — true nếu kết nối thành công
 */
static bool mqtt_connect() {
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("[MQTT] Bỏ qua connect — WiFi chưa kết nối");
        return false;
    }

    mqtt_sync_time();
    mqttClient.setKeepAlive(mqttKeepAliveSec);

    Serial.printf("[MQTT] Đang kết nối đến %s:%d...\n",
                  MQTT_BROKER_HOST, MQTT_BROKER_PORT);
    
    // Last Will và Testament — thông báo offline khi mất kết nối đột ngột
    String lwtTopic   = String(TOPIC_STATUS);
    String lwtPayload = "{\"online\":false,\"status\":\"offline\",\"reason\":\"mqtt_lwt\",\"device_id\":\"" DEVICE_ID "\"}";
    
    bool connected = mqttClient.connect(
        MQTT_CLIENT_ID,
        MQTT_USERNAME,
        MQTT_PASSWORD,
        lwtTopic.c_str(),
        1,               // QoS 1 cho LWT
        true,            // Retain LWT message
        lwtPayload.c_str()
    );
    
    if (connected) {
        Serial.println("[MQTT] Kết nối thành công!");
        mqtt_subscribe_all();
        
        // Publish online status
        mqtt_publish_status(true);
        return true;
    }
    
    Serial.printf("[MQTT] Kết nối thất bại, rc=%d\n", mqttClient.state());
    return false;
}

// ==============================================================
// Public API
// ==============================================================

/**
 * Khởi tạo MQTT client — gọi trong setup() sau khi WiFi connected
 */
void mqtt_init() {
    mqtt_load_runtime_config();
    wifiClient.setCACert(ISRG_ROOT_X1_CA);
    wifiClient.setHandshakeTimeout(15);
    mqttClient.setServer(MQTT_BROKER_HOST, MQTT_BROKER_PORT);
    mqttClient.setCallback(mqtt_callback);
    Serial.printf("[MQTT] Cấp buffer %u bytes\n", MQTT_MAX_PACKET_BYTES);
    mqttClient.setBufferSize(MQTT_MAX_PACKET_BYTES);
    mqttClient.setKeepAlive(mqttKeepAliveSec);
    
    Serial.println("[MQTT] Khởi tạo MQTT client");
    mqtt_connect();
}

/**
 * Gọi định kỳ trong loop() để duy trì kết nối và xử lý messages
 */
void mqtt_loop() {
    if (WiFi.status() != WL_CONNECTED) {
        // Không gửi DISCONNECT sạch ở đây để broker còn phát LWT khi mất WiFi thật.
        return;
    }

    if (!mqttClient.connected()) {
        unsigned long now = millis();
        if (now - lastReconnectAttempt > MQTT_RECONNECT_MS) {
            lastReconnectAttempt = now;
            Serial.println("[MQTT] Mất kết nối — đang thử lại...");
            mqtt_connect();
        }
    } else {
        mqttClient.loop();
        if (mqttReconnectRequested) {
            mqttReconnectRequested = false;
            mqttClient.disconnect();
            lastReconnectAttempt = 0;
        }
    }
}

/**
 * Publish dữ liệu cảm biến DHT11
 * @input temp_air  (float) — nhiệt độ không khí °C
 * @input humidity  (float) — độ ẩm %
 * @output bool — true nếu publish thành công
 */
bool mqtt_publish_dht11(float temp_air, float humidity) {
    if (!mqttClient.connected()) return false;
    
    StaticJsonDocument<128> doc;
    doc["temp_air"] = roundf(temp_air * 10.0f) / 10.0f;
    doc["humidity"] = roundf(humidity * 10.0f) / 10.0f;
    doc["ts"]       = millis() / 1000;  // Unix timestamp gần đúng
    
    char buffer[128];
    serializeJson(doc, buffer);
    
    bool ok = mqttClient.publish(TOPIC_SENSOR_DHT11, buffer, false);
    if (ok) Serial.printf("[MQTT] DHT11 → %s\n", buffer);
    return ok;
}

/**
 * Publish nhiệt độ nước DS18B20
 * @input temp_water (float) — nhiệt độ nước °C
 * @output bool — true nếu thành công
 */
bool mqtt_publish_water_temp(float temp_water) {
    if (!mqttClient.connected()) return false;
    
    StaticJsonDocument<64> doc;
    doc["temp_water"] = roundf(temp_water * 100.0f) / 100.0f;
    doc["ts"]         = millis() / 1000;
    
    char buffer[64];
    serializeJson(doc, buffer);
    
    return mqttClient.publish(TOPIC_SENSOR_WATER, buffer, false);
}

/**
 * Publish ảnh JPEG binary qua MQTT
 * @input data   (uint8_t*) — dữ liệu JPEG
 * @input length (size_t)   — kích thước byte
 * @output bool — true nếu thành công
 */
bool mqtt_publish_image(uint8_t* data, size_t length) {
    if (!mqttClient.connected()) {
        Serial.println("[MQTT] Bỏ qua publish ảnh — chưa kết nối");
        return false;
    }

    if (length > MQTT_MAX_PACKET_BYTES) {
        Serial.printf("[MQTT] Ảnh quá lớn (%zu bytes > %u bytes) — giảm framesize/quality\n",
                      length, MQTT_MAX_PACKET_BYTES);
        return false;
    }
    
    Serial.printf("[MQTT] Publish ảnh %zu bytes → %s\n", length, TOPIC_CAMERA_IMAGE);
    
    // Publish binary, QoS 0 (không cần ACK)
    bool ok = mqttClient.publish(TOPIC_CAMERA_IMAGE, data, length, false);
    
    if (!ok) {
        Serial.println("[MQTT] Lỗi publish ảnh — kiểm tra max_packet_size");
    }
    return ok;
}

/**
 * Publish trạng thái thiết bị (WiFi RSSI, uptime, heap, relay states)
 * @input online (bool) — true nếu online
 */
bool mqtt_publish_status(bool online) {
    if (!mqttClient.connected() && online) return false;
    
    StaticJsonDocument<256> doc;
    doc["online"]    = online;
    doc["status"]    = online ? "online" : "offline";
    doc["reason"]    = online ? "heartbeat" : "manual";
    doc["device_id"] = DEVICE_ID;
    doc["wifi_rssi"] = WiFi.RSSI();
    doc["uptime"]    = millis() / 1000;
    doc["heap"]      = ESP.getFreeHeap();
    doc["ir_bright"] = ir_led_get_brightness();
    doc["lwt_keepalive_sec"] = mqttKeepAliveSec;
    
    // Trạng thái relay
    JsonObject relays = doc.createNestedObject("relays");
    for (int i = 1; i <= 4; i++) {
        relays[String("r") + i] = relay_get_state(i);
    }
    
    char buffer[256];
    serializeJson(doc, buffer);
    
    return mqttClient.publish(TOPIC_STATUS, buffer, true);  // Retain = true
}

/**
 * Kiểm tra xem MQTT có đang kết nối không
 * @output bool — true nếu connected
 */
bool mqtt_is_connected() {
    return mqttClient.connected();
}
