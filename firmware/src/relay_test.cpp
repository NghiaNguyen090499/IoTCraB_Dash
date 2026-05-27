/**
 * @nhom     : cuaLot-system / Firmware / ESP32 DevKit V1
 * @chucnang : Test bật/tắt module relay 1 kênh kích mức cao 5V
 *             - GPIO5 → chân S (Signal) của module relay
 *             - HIGH = bật relay, LOW = tắt relay
 *             - Chu kỳ: bật 3 giây → tắt 3 giây
 * @input    : Không
 * @output   : Serial 115200 — trạng thái relay
 * @lienquan : platformio.ini (env:esp32_relay_test)
 * @alias    : relay, test, gpio, devkit
 */

#include <Arduino.h>

// ── Cấu hình Relay ──────────────────────────────────────────
#define RELAY_PIN    5     // GPIO5 (D5) → chân S của module relay
#define RELAY_ON     HIGH  // Kích mức cao → relay bật
#define RELAY_OFF    LOW   // Mức thấp → relay tắt

// Chu kỳ bật/tắt (ms)
#define TOGGLE_INTERVAL_MS 3000  // 3 giây

// Biến trạng thái
bool relayState = false;
unsigned long lastToggle = 0;
unsigned long toggleCount = 0;

// ── setup() ──────────────────────────────────────────────────
void setup() {
  Serial.begin(115200);
  delay(1000);

  Serial.println();
  Serial.println("==============================================");
  Serial.println("  cuaLot — TEST RELAY");
  Serial.println("  Board : ESP32 DevKit V1");
  Serial.printf("  Chân  : GPIO%d\n", RELAY_PIN);
  Serial.println("  Loại  : Kích mức cao (Active HIGH) 5V");
  Serial.println("  Chu kỳ: 3 giây bật / 3 giây tắt");
  Serial.println("==============================================");
  Serial.println();

  // Cấu hình chân relay là OUTPUT
  pinMode(RELAY_PIN, OUTPUT);

  // Đảm bảo relay tắt khi khởi động
  digitalWrite(RELAY_PIN, RELAY_OFF);
  Serial.println("[Relay] Khởi tạo OK — relay TẮT");
  Serial.println("[Relay] Bắt đầu chu kỳ bật/tắt...");
  Serial.println();
}

// ── loop() ───────────────────────────────────────────────────
void loop() {
  unsigned long now = millis();

  if (now - lastToggle >= TOGGLE_INTERVAL_MS) {
    lastToggle = now;
    toggleCount++;

    // Đảo trạng thái relay
    relayState = !relayState;
    digitalWrite(RELAY_PIN, relayState ? RELAY_ON : RELAY_OFF);

    if (relayState) {
      Serial.printf("[#%lu] 🔴 Relay BẬT  — GPIO%d = HIGH\n", toggleCount, RELAY_PIN);
    } else {
      Serial.printf("[#%lu] ⚪ Relay TẮT  — GPIO%d = LOW\n", toggleCount, RELAY_PIN);
    }
  }

  delay(10);
}
