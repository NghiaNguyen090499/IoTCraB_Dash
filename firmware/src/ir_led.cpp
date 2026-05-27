/**
 * @nhom     : cuaLot-system / Firmware / ESP32-CAM
 * @chucnang : Điều khiển IR LED 940nm qua PWM (độ sáng 0-100%)
 *             Dùng ESP32 LEDC (LED Control) peripheral
 *             Hỗ trợ parse lệnh JSON: {"brightness":80}
 * @input    : brightness (int 0-100)
 * @output   : void
 * @lienquan : src/config.h, src/main.cpp
 * @alias    : ir, led, pwm, brightness, night-vision
 */

#include "ir_led.h"
#include "config.h"
#include <ArduinoJson.h>

// Mức sáng hiện tại (0-100)
static int current_brightness = 0;

/**
 * Khởi tạo IR LED PWM — gọi trong setup()
 * Mặc định: tắt (brightness = 0)
 */
void ir_led_init() {
    // Cấu hình LEDC channel
    ledcSetup(IR_LED_CHANNEL, IR_LED_FREQ, IR_LED_RES);
    
    // Gắn pin vào LEDC channel
    ledcAttachPin(IR_LED_PIN, IR_LED_CHANNEL);
    
    // Tắt LED ban đầu
    ledcWrite(IR_LED_CHANNEL, 0);
    current_brightness = 0;
    
    Serial.println("[IR LED] Khởi tạo PWM OK — brightness: 0%");
}

/**
 * Đặt độ sáng IR LED
 * @input brightness (int) — 0 (tắt) đến 100 (sáng tối đa)
 */
void ir_led_set_brightness(int brightness) {
    // Clamp trong range 0-100
    brightness = constrain(brightness, 0, 100);
    
    // Convert 0-100% sang 0-255 (8-bit PWM)
    int pwm_value = map(brightness, 0, 100, 0, 255);
    
    ledcWrite(IR_LED_CHANNEL, pwm_value);
    current_brightness = brightness;
    
    Serial.printf("[IR LED] Brightness: %d%% (PWM: %d/255)\n",
                  brightness, pwm_value);
}

/**
 * Parse lệnh JSON từ MQTT và đặt độ sáng
 * JSON format: {"brightness":80}
 * @input payload (const char*) — chuỗi JSON từ MQTT
 * @output bool — true nếu thành công
 */
bool ir_led_handle_command(const char* payload) {
    StaticJsonDocument<64> doc;
    DeserializationError err = deserializeJson(doc, payload);
    
    if (err) {
        Serial.printf("[IR LED] Lỗi parse JSON: %s\n", err.c_str());
        return false;
    }
    
    if (!doc.containsKey("brightness")) {
        Serial.println("[IR LED] JSON thiếu field 'brightness'");
        return false;
    }
    
    int brightness = doc["brightness"].as<int>();
    ir_led_set_brightness(brightness);
    return true;
}

/**
 * Lấy độ sáng hiện tại
 * @output int — 0-100
 */
int ir_led_get_brightness() {
    return current_brightness;
}

/**
 * Tắt IR LED
 */
void ir_led_off() {
    ir_led_set_brightness(0);
}
