/**
 * @nhom     : cuaLot-system / Firmware / ESP32 DevKit V1
 * @chucnang : Test đọc cảm biến DHT11 — in nhiệt độ + độ ẩm ra Serial Monitor
 *             Board: ESP32 DevKit V1
 *             Chân DHT11: GPIO2
 * @input    : Không
 * @output   : Serial 115200 — nhiệt độ (°C), độ ẩm (%)
 * @lienquan : platformio.ini (env:esp32_dht11_test)
 * @alias    : dht11, test, sensor, devkit
 */

#include <Arduino.h>
#include <DHT.h>

// ── Cấu hình DHT11 ──────────────────────────────────────────
#define DHT_PIN 4      // GPIO4 (D4) — chân DATA của DHT11
#define DHT_TYPE DHT11 // Loại cảm biến

// Chu kỳ đọc (ms) — DHT11 cần tối thiểu 2 giây giữa các lần đọc
#define READ_INTERVAL_MS 3000

// ── Khởi tạo đối tượng cảm biến ─────────────────────────────
DHT dht(DHT_PIN, DHT_TYPE);

// Biến đếm số lần đọc
unsigned long readCount = 0;

// ── setup() — chạy một lần khi khởi động ────────────────────
void setup() {
  Serial.begin(115200);
  delay(1000); // Chờ Serial ổn định

  Serial.println();
  Serial.println("==============================================");
  Serial.println("  cuaLot — TEST DHT11");
  Serial.println("  Board : ESP32 DevKit V1");
  Serial.printf("  Chân  : GPIO%d\n", DHT_PIN);
  Serial.println("  Chu kỳ: 3 giây/lần đọc");
  Serial.println("==============================================");
  Serial.println();

  // Khởi tạo DHT11
  dht.begin();
  Serial.println("[DHT11] Khởi tạo thành công — chờ 2 giây warm-up...");
  delay(2000); // DHT11 cần thời gian ổn định sau khi cấp nguồn
}

// ── loop() — vòng lặp đọc cảm biến ─────────────────────────
void loop() {
  // Đọc nhiệt độ và độ ẩm
  float humidity = dht.readHumidity();
  float temperature = dht.readTemperature();

  readCount++;

  // Kiểm tra lỗi đọc
  if (isnan(humidity) || isnan(temperature)) {
    Serial.printf("[#%lu] ❌ Lỗi đọc DHT11 — kiểm tra:\n", readCount);
    Serial.println("       1. Dây nối DATA → GPIO2");
    Serial.println("       2. Dây VCC → 3.3V (hoặc 5V)");
    Serial.println("       3. Dây GND → GND");
    Serial.println("       4. Điện trở 10kΩ pull-up giữa DATA và VCC");
    Serial.println();
  } else {
    // Tính heat index (chỉ số nhiệt cảm nhận)
    float heatIndex = dht.computeHeatIndex(temperature, humidity, false);

    Serial.printf(
        "[#%lu] ✅ Nhiệt độ: %.1f°C  |  Độ ẩm: %.1f%%  |  Heat Index: %.1f°C\n",
        readCount, temperature, humidity, heatIndex);
  }

  // Chờ trước lần đọc tiếp theo
  delay(READ_INTERVAL_MS);
}
