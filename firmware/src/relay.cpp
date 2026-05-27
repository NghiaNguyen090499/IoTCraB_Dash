/**
 * @nhom     : cuaLot-system / Firmware / ESP32-CAM
 * @chucnang : Điều khiển 4 kênh relay
 *             - Active LOW relay module (set LOW = bật relay)
 *             - Parse lệnh JSON từ MQTT: {"channel":1,"state":"on"}
 *             - Ghi log serial mọi thao tác
 * @input    : channel (int 1-4), state (bool)
 * @output   : void
 * @lienquan : src/config.h, src/mqtt_client.cpp
 * @alias    : relay, gpio, control, switch
 */

#include "relay.h"
#include "config.h"
#include <ArduinoJson.h>

// Mapping channel 1-4 → GPIO pin
static const uint8_t RELAY_PINS[4] = {
    RELAY_PIN_1,  // Channel 1: Bơm khí
    RELAY_PIN_2,  // Channel 2: Đèn IR phụ
    RELAY_PIN_3,  // Channel 3: Bơm nước
    RELAY_PIN_4   // Channel 4: Dự phòng
};

// Tên thân thiện cho từng kênh
static const char* RELAY_NAMES[4] = {
    "Bom khi",
    "Den IR",
    "Bom nuoc",
    "Du phong"
};

// Trạng thái hiện tại của từng relay
static bool relay_states[4] = {false, false, false, false};

/**
 * Khởi tạo 4 pin relay — gọi trong setup()
 * Tất cả relay ở trạng thái OFF khi khởi động
 */
void relay_init() {
    for (int i = 0; i < 4; i++) {
        pinMode(RELAY_PINS[i], OUTPUT);
        // Active LOW: HIGH = relay tắt
        digitalWrite(RELAY_PINS[i], HIGH);
        relay_states[i] = false;
    }
    Serial.println("[Relay] Khởi tạo 4 kênh relay — tất cả OFF");
}

/**
 * Bật/tắt một kênh relay
 * @input channel (int) — kênh 1-4
 * @input state (bool)  — true=bật, false=tắt
 * @output bool — true nếu thành công
 */
bool relay_set(int channel, bool state) {
    // Validate channel
    if (channel < 1 || channel > 4) {
        Serial.printf("[Relay] Channel không hợp lệ: %d\n", channel);
        return false;
    }
    
    int idx = channel - 1;  // Convert 1-indexed sang 0-indexed
    
    // Active LOW: bật relay = set LOW, tắt = set HIGH
    digitalWrite(RELAY_PINS[idx], state ? LOW : HIGH);
    relay_states[idx] = state;
    
    Serial.printf("[Relay] Channel %d (%s): %s\n",
                  channel, RELAY_NAMES[idx], state ? "ON" : "OFF");
    return true;
}

/**
 * Parse lệnh JSON từ MQTT và điều khiển relay
 * JSON format: {"channel":1,"state":"on"} hoặc {"channel":2,"state":"off"}
 * @input payload (const char*) — chuỗi JSON từ MQTT
 * @output bool — true nếu parse và thực thi thành công
 */
bool relay_handle_command(const char* payload) {
    // Parse JSON
    StaticJsonDocument<128> doc;
    DeserializationError err = deserializeJson(doc, payload);
    
    if (err) {
        Serial.printf("[Relay] Lỗi parse JSON: %s\n", err.c_str());
        return false;
    }
    
    // Lấy channel
    if (!doc.containsKey("channel") || !doc.containsKey("state")) {
        Serial.println("[Relay] JSON thiếu field 'channel' hoặc 'state'");
        return false;
    }
    
    int channel     = doc["channel"].as<int>();
    const char* stateStr = doc["state"].as<const char*>();
    
    // Parse state string
    bool state = false;
    if (strcmp(stateStr, "on") == 0 || strcmp(stateStr, "1") == 0) {
        state = true;
    } else if (strcmp(stateStr, "off") == 0 || strcmp(stateStr, "0") == 0) {
        state = false;
    } else {
        Serial.printf("[Relay] State không hợp lệ: %s\n", stateStr);
        return false;
    }
    
    return relay_set(channel, state);
}

/**
 * Lấy trạng thái relay dạng JSON để publish status
 * @output String — JSON {"r1":false,"r2":false,"r3":true,"r4":false}
 */
String relay_get_status_json() {
    StaticJsonDocument<128> doc;
    doc["r1"] = relay_states[0];
    doc["r2"] = relay_states[1];
    doc["r3"] = relay_states[2];
    doc["r4"] = relay_states[3];
    
    String output;
    serializeJson(doc, output);
    return output;
}

/**
 * Lấy trạng thái một kênh relay
 * @input channel (int) — kênh 1-4
 * @output bool — true nếu đang bật
 */
bool relay_get_state(int channel) {
    if (channel < 1 || channel > 4) return false;
    return relay_states[channel - 1];
}
