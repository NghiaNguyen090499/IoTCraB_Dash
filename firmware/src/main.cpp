/**
 * @nhom     : cuaLot-system / Firmware / ESP32-CAM
 * @chucnang : File chính — setup() và loop() của firmware
 *             - Kết nối WiFi, MQTT
 *             - Vòng lặp đọc cảm biến và chụp ảnh
 *             - Watchdog timer 30 giây
 *             - OTA update qua WiFi
 * @lienquan : src/config.h, src/sensors.h, src/camera.h,
 *             src/mqtt_client.h, src/relay.h, src/ir_led.h
 * @alias    : main, setup, loop, entry-point, firmware
 */

#include <Arduino.h>
#include <WiFi.h>
#include <ArduinoOTA.h>
#include <esp_task_wdt.h>

#include "config.h"
#include "sensors.h"
#include "camera.h"
#include "mqtt_client.h"
#include "relay.h"
#include "ir_led.h"

// ==============================================================
// Biến toàn cục — interval timers
// ==============================================================
static unsigned long lastSensorTime  = 0;   // Thời điểm đọc cảm biến lần cuối
static unsigned long lastCameraTime  = 0;   // Thời điểm chụp ảnh lần cuối
static unsigned long lastStatusTime  = 0;   // Thời điểm gửi status lần cuối
static unsigned long waterTempReqTime = 0;  // Thời điểm yêu cầu đọc DS18B20

// Intervals có thể thay đổi qua MQTT (mặc định từ config.h)
static int sensor_interval_sec = SENSOR_INTERVAL_SEC;
static int camera_interval_sec = CAMERA_INTERVAL_SEC;
static int status_interval_sec = STATUS_INTERVAL_SEC;
static bool camera_enabled = false;
static volatile bool camera_capture_requested = false;

void app_set_camera_enabled(bool enabled) {
    camera_enabled = enabled;
    Serial.printf("[Main] Camera capture %s\n", camera_enabled ? "ENABLED" : "DISABLED");
}

void app_set_camera_interval_sec(int interval_sec) {
    if (interval_sec >= 5 && interval_sec <= 3600) {
        camera_interval_sec = interval_sec;
        Serial.printf("[Main] Camera interval -> %d giây\n", camera_interval_sec);
    }
}

void app_request_camera_capture() {
    camera_capture_requested = true;
    Serial.println("[Main] Camera capture one-shot requested");
}

// ==============================================================
// WiFi Connection
// ==============================================================
/**
 * Kết nối WiFi — blocking cho đến khi thành công hoặc timeout
 */
static void wifi_connect() {
    Serial.printf("[WiFi] Đang kết nối SSID: %s\n", WIFI_SSID);
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASS);
    
    unsigned long start = millis();
    while (WiFi.status() != WL_CONNECTED) {
        delay(500);
        Serial.print(".");
        
        // Timeout 20 giây → restart
        if (millis() - start > WIFI_TIMEOUT_MS) {
            Serial.println("\n[WiFi] Timeout — restarting...");
            ESP.restart();
        }
    }
    
    Serial.printf("\n[WiFi] Kết nối thành công — IP: %s\n",
                  WiFi.localIP().toString().c_str());
    Serial.printf("[WiFi] RSSI: %d dBm\n", WiFi.RSSI());
}

/**
 * Cấu hình OTA update qua WiFi
 */
static void ota_setup() {
    ArduinoOTA.setHostname(OTA_HOSTNAME);
    ArduinoOTA.setPassword(OTA_PASSWORD);
    
    ArduinoOTA.onStart([]() {
        Serial.println("[OTA] Bắt đầu cập nhật firmware...");
        // Tắt tất cả relay trước khi OTA
        for (int i = 1; i <= 4; i++) relay_set(i, false);
        ir_led_off();
    });
    
    ArduinoOTA.onEnd([]() {
        Serial.println("[OTA] Hoàn thành — restarting...");
    });
    
    ArduinoOTA.onProgress([](unsigned int progress, unsigned int total) {
        Serial.printf("[OTA] Tiến độ: %u%%\r", (progress / (total / 100)));
        esp_task_wdt_reset();  // Feed watchdog trong lúc OTA
    });
    
    ArduinoOTA.onError([](ota_error_t error) {
        Serial.printf("[OTA] Lỗi: %u\n", error);
    });
    
    ArduinoOTA.begin();
    Serial.printf("[OTA] Ready — hostname: %s\n", OTA_HOSTNAME);
}

// ==============================================================
// setup() — chạy một lần khi khởi động
// ==============================================================
void setup() {
    Serial.begin(115200);
    delay(1000);
    
    Serial.println("==============================================");
    Serial.println("  cuaLot IoT Firmware v1.0");
    Serial.printf("  Device ID: %s\n", DEVICE_ID);
    Serial.println("==============================================");
    
    // ── Bước 1: Khởi tạo các module hardware ──────────────────
    relay_init();    // Tắt tất cả relay
    ir_led_init();   // IR LED off
    sensors_init();  // DHT11 + DS18B20
    
    // ── Bước 2: Khởi tạo camera ───────────────────────────────
    if (!camera_init()) {
        Serial.println("[Main] FATAL: Không khởi tạo được camera — restart!");
        delay(3000);
        ESP.restart();
    }
    
    // ── Bước 3: Kết nối WiFi ──────────────────────────────────
    wifi_connect();
    
    // ── Bước 4: Cấu hình OTA ──────────────────────────────────
    ota_setup();
    
    // ── Bước 5: Kết nối MQTT ──────────────────────────────────
    mqtt_init();
    
    // ── Bước 6: Cài đặt Watchdog Timer ───────────────────────
    esp_task_wdt_init(WATCHDOG_TIMEOUT_SEC, true);  // true = panic (restart)
    esp_task_wdt_add(NULL);  // Đăng ký task hiện tại
    
    Serial.println("[Main] Setup hoàn tất — bắt đầu vòng lặp chính");
    
    // ── Yêu cầu đọc DS18B20 lần đầu (cần 750ms trước khi đọc kết quả)
    sensors_request_water_temp();
    waterTempReqTime = millis();
}

// ==============================================================
// loop() — vòng lặp chính
// ==============================================================
void loop() {
    unsigned long now = millis();
    
    // ── Feed watchdog ──────────────────────────────────────────
    esp_task_wdt_reset();
    
    // ── Xử lý OTA requests ────────────────────────────────────
    ArduinoOTA.handle();
    
    // ── Xử lý MQTT messages ───────────────────────────────────
    mqtt_loop();
    
    // ── Đọc và publish cảm biến theo interval ─────────────────
    if (now - lastSensorTime >= (unsigned long)sensor_interval_sec * 1000) {
        lastSensorTime = now;
        
        // Đọc DHT11
        float tempAir = sensors_read_temp_air();
        float humidity = sensors_read_humidity();
        
        if (sensors_validate(tempAir, -10.0f, 60.0f) &&
            sensors_validate(humidity, SENSOR_HUMIDITY_MIN, SENSOR_HUMIDITY_MAX)) {
            mqtt_publish_dht11(tempAir, humidity);
            Serial.printf("[Main] DHT11 — Nhiệt KK: %.1f°C, Độ ẩm: %.1f%%\n",
                          tempAir, humidity);
        } else {
            Serial.println("[Main] DHT11 đọc sai — bỏ qua publish");
        }
        
        // Đọc DS18B20 (chỉ đọc nếu đã chờ đủ 750ms kể từ request)
        if (now - waterTempReqTime >= 750) {
            float tempWater = sensors_read_temp_water();
            
            if (sensors_validate(tempWater, SENSOR_TEMP_WATER_MIN, SENSOR_TEMP_WATER_MAX)) {
                mqtt_publish_water_temp(tempWater);
                Serial.printf("[Main] DS18B20 — Nhiệt nước: %.2f°C\n", tempWater);
            } else {
                Serial.println("[Main] DS18B20 đọc sai — bỏ qua publish");
            }
        }
        
        // Yêu cầu đọc lần tiếp theo (non-blocking)
        sensors_request_water_temp();
        waterTempReqTime = now;
    }
    
    // ── Chụp ảnh và publish theo interval ─────────────────────
    if (camera_capture_requested ||
        (camera_enabled && now - lastCameraTime >= (unsigned long)camera_interval_sec * 1000)) {
        camera_capture_requested = false;
        lastCameraTime = now;
        
        camera_fb_t* fb = camera_capture();
        if (fb != nullptr) {
            bool ok = mqtt_publish_image(fb->buf, fb->len);
            camera_fb_return(fb);  // QUAN TRỌNG: Trả buffer sau khi publish
            
            if (!ok) {
                Serial.println("[Main] Lỗi publish ảnh — sẽ thử lại sau");
            }
        }
    }
    
    // ── Publish status theo interval ──────────────────────────
    if (now - lastStatusTime >= (unsigned long)status_interval_sec * 1000) {
        lastStatusTime = now;
        mqtt_publish_status(true);
    }
    
    // ── Kiểm tra WiFi connection ──────────────────────────────
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("[Main] WiFi mất kết nối — đang kết nối lại...");
        WiFi.reconnect();
        delay(2000);
    }
    
    // Yield để tránh WDT trigger (không dùng delay dài trong loop)
    delay(10);
}
