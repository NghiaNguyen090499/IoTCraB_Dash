#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <math.h>
#include <time.h>

#include "secrets.h"
#include "certs.h"

#ifndef SIM_DEVICE_ID
#define SIM_DEVICE_ID "esp32devkit_sim_001"
#endif

#ifndef SIM_MQTT_HOST
#define SIM_MQTT_HOST "nghiadev.click"
#endif

#ifndef SIM_MQTT_PORT
#define SIM_MQTT_PORT 8883
#endif

#ifndef LED_PIN
#define LED_PIN 2
#endif

static const char* WIFI_SSID = SECRET_WIFI_SSID;
static const char* WIFI_PASS = SECRET_WIFI_PASS;
static const char* MQTT_HOST = SIM_MQTT_HOST;
static const int MQTT_PORT = SIM_MQTT_PORT;
#ifndef SECRET_MQTT_PASSWORD_ESP32_SIM
#define SECRET_MQTT_PASSWORD_ESP32_SIM SECRET_MQTT_PASSWORD
#endif
static const char* MQTT_PASS = SECRET_MQTT_PASSWORD_ESP32_SIM;
static const char* MQTT_CLIENT_ID = SIM_DEVICE_ID;
static const char* DEVICE_ID = SIM_DEVICE_ID;
static const char* MQTT_USER = MQTT_CLIENT_ID;

static const unsigned long WIFI_TIMEOUT_MS = 20000;
static const unsigned long MQTT_RECONNECT_MS = 5000;
static const unsigned long SENSOR_INTERVAL_MS = 10000;
static const unsigned long STATUS_INTERVAL_MS = 30000;
static const unsigned long NTP_TIMEOUT_MS = 15000;
static const char* NTP_SERVER_1 = "pool.ntp.org";
static const char* NTP_SERVER_2 = "time.google.com";

static WiFiClientSecure wifiClient;
static PubSubClient mqtt(wifiClient);

static unsigned long lastMqttAttempt = 0;
static unsigned long lastSensorPublish = 0;
static unsigned long lastStatusPublish = 0;
static bool ledOn = false;
static bool relayStates[4] = {false, false, false, false};
static int irBrightness = 0;
static bool tlsTimeReady = false;

static String topic(const char* suffix) {
    return String("cuaLot/") + DEVICE_ID + suffix;
}

static float wave(float center, float amplitude, float periodMs, float phase) {
    float angle = ((float)millis() / periodMs) * 2.0f * PI + phase;
    return center + amplitude * sinf(angle);
}

static void blink() {
    ledOn = !ledOn;
    digitalWrite(LED_PIN, ledOn ? HIGH : LOW);
}

static void connect_wifi() {
    Serial.printf("[WiFi] Connecting to %s\n", WIFI_SSID);
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASS);

    unsigned long started = millis();
    while (WiFi.status() != WL_CONNECTED) {
        delay(500);
        Serial.print(".");
        blink();

        if (millis() - started > WIFI_TIMEOUT_MS) {
            Serial.println("\n[WiFi] Timeout, restarting...");
            ESP.restart();
        }
    }

    digitalWrite(LED_PIN, HIGH);
    Serial.printf("\n[WiFi] Connected, IP=%s, RSSI=%d dBm\n",
                  WiFi.localIP().toString().c_str(), WiFi.RSSI());
}

static bool sync_tls_time() {
    if (tlsTimeReady) return true;

    Serial.println("[TLS] Syncing NTP time...");
    configTime(0, 0, NTP_SERVER_1, NTP_SERVER_2);

    unsigned long started = millis();
    time_t nowTs = time(nullptr);
    while (nowTs < 1700000000 && millis() - started < NTP_TIMEOUT_MS) {
        delay(250);
        Serial.print(".");
        nowTs = time(nullptr);
    }
    Serial.println();

    tlsTimeReady = nowTs >= 1700000000;
    if (!tlsTimeReady) {
        Serial.println("[TLS] NTP sync failed; MQTT TLS may fail");
    }
    return tlsTimeReady;
}

static void publish_status(bool online) {
    JsonDocument doc;
    doc["online"] = online;
    doc["device_id"] = DEVICE_ID;
    doc["simulated"] = true;
    doc["wifi_rssi"] = WiFi.RSSI();
    doc["uptime"] = millis() / 1000;
    doc["heap"] = ESP.getFreeHeap();
    doc["ir_bright"] = irBrightness;

    JsonObject relays = doc["relays"].to<JsonObject>();
    for (int i = 0; i < 4; i++) {
        relays[String("r") + (i + 1)] = relayStates[i];
    }

    char buffer[256];
    serializeJson(doc, buffer, sizeof(buffer));

    String statusTopic = topic("/status");
    bool ok = mqtt.publish(statusTopic.c_str(), buffer, true);
    Serial.printf("[MQTT] status %s: %s\n", ok ? "OK" : "FAIL", buffer);
}

static void publish_sensors() {
    float tempAir = wave(27.0f, 1.8f, 90000.0f, 0.0f);
    float humidity = wave(68.0f, 8.0f, 120000.0f, 1.1f);
    float tempWater = wave(28.0f, 1.2f, 150000.0f, 2.2f);

    JsonDocument dht;
    dht["temp_air"] = roundf(tempAir * 10.0f) / 10.0f;
    dht["humidity"] = roundf(humidity * 10.0f) / 10.0f;
    dht["ts"] = millis() / 1000;
    dht["simulated"] = true;

    char dhtBuffer[160];
    serializeJson(dht, dhtBuffer, sizeof(dhtBuffer));

    String dhtTopic = topic("/sensor/dht11");
    bool dhtOk = mqtt.publish(dhtTopic.c_str(), dhtBuffer, false);
    Serial.printf("[MQTT] dht11 %s: %s\n", dhtOk ? "OK" : "FAIL", dhtBuffer);

    JsonDocument water;
    water["temp_water"] = roundf(tempWater * 100.0f) / 100.0f;
    water["ts"] = millis() / 1000;
    water["simulated"] = true;

    char waterBuffer[128];
    serializeJson(water, waterBuffer, sizeof(waterBuffer));

    String waterTopic = topic("/sensor/water");
    bool waterOk = mqtt.publish(waterTopic.c_str(), waterBuffer, false);
    Serial.printf("[MQTT] water %s: %s\n", waterOk ? "OK" : "FAIL", waterBuffer);
}

static void handle_control(char* rawTopic, byte* payload, unsigned int length) {
    String message;
    message.reserve(length + 1);
    for (unsigned int i = 0; i < length; i++) {
        message += (char)payload[i];
    }

    Serial.printf("[MQTT] control topic=%s payload=%s\n", rawTopic, message.c_str());

    JsonDocument doc;
    DeserializationError err = deserializeJson(doc, message);
    if (err) {
        Serial.printf("[MQTT] control JSON error: %s\n", err.c_str());
        return;
    }

    String t = rawTopic;
    if (t.endsWith("/control/relay")) {
        int channel = doc["channel"] | 0;
        bool state = doc["state"] | false;
        if (channel >= 1 && channel <= 4) {
            relayStates[channel - 1] = state;
            Serial.printf("[SIM] relay r%d=%s\n", channel, state ? "ON" : "OFF");
            publish_status(true);
        }
    } else if (t.endsWith("/control/ir")) {
        irBrightness = constrain(doc["brightness"] | irBrightness, 0, 255);
        Serial.printf("[SIM] ir_brightness=%d\n", irBrightness);
        publish_status(true);
    }
}

static bool connect_mqtt() {
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("[MQTT] Skip connect, WiFi is offline");
        return false;
    }

    sync_tls_time();

    Serial.printf("[MQTT] Connecting to %s:%d as %s\n", MQTT_HOST, MQTT_PORT, MQTT_CLIENT_ID);

    String statusTopic = topic("/status");
    String lwt = String("{\"online\":false,\"device_id\":\"") + DEVICE_ID +
                 "\",\"simulated\":true}";

    bool ok = mqtt.connect(
        MQTT_CLIENT_ID,
        MQTT_USER,
        MQTT_PASS,
        statusTopic.c_str(),
        1,
        true,
        lwt.c_str()
    );

    if (!ok) {
        Serial.printf("[MQTT] Connect failed, rc=%d\n", mqtt.state());
        return false;
    }

    Serial.println("[MQTT] Connected");
    mqtt.subscribe(topic("/control/relay").c_str(), 1);
    mqtt.subscribe(topic("/control/ir").c_str(), 1);
    publish_status(true);
    return true;
}

static void ensure_mqtt() {
    if (WiFi.status() != WL_CONNECTED) {
        if (mqtt.connected()) mqtt.disconnect();
        return;
    }

    if (mqtt.connected()) {
        mqtt.loop();
        return;
    }

    unsigned long now = millis();
    if (now - lastMqttAttempt >= MQTT_RECONNECT_MS) {
        lastMqttAttempt = now;
        connect_mqtt();
    }
}

void setup() {
    Serial.begin(115200);
    delay(500);

    pinMode(LED_PIN, OUTPUT);
    digitalWrite(LED_PIN, LOW);

    Serial.println();
    Serial.println("ESP32 DevKit V4 MQTT simulator");
    Serial.printf("Device ID: %s\n", DEVICE_ID);

    connect_wifi();

    wifiClient.setCACert(ISRG_ROOT_X1_CA);
    wifiClient.setHandshakeTimeout(15);
    mqtt.setServer(MQTT_HOST, MQTT_PORT);
    mqtt.setCallback(handle_control);
    mqtt.setBufferSize(512);
    mqtt.setKeepAlive(60);
    connect_mqtt();
}

void loop() {
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("[WiFi] Disconnected, reconnecting...");
        connect_wifi();
    }

    ensure_mqtt();

    unsigned long now = millis();
    if (mqtt.connected() && now - lastSensorPublish >= SENSOR_INTERVAL_MS) {
        lastSensorPublish = now;
        publish_sensors();
        blink();
    }

    if (mqtt.connected() && now - lastStatusPublish >= STATUS_INTERVAL_MS) {
        lastStatusPublish = now;
        publish_status(true);
    }

    delay(10);
}
