/**
 * @nhom     : cuaLot-system / Firmware / ESP32-CAM
 * @chucnang : Hàm đọc cảm biến DHT11 và DS18B20
 *             - DHT11: nhiệt độ + độ ẩm không khí
 *             - DS18B20: nhiệt độ nước (OneWire, nhiều sensor trên 1 bus)
 * @input    : Không (sử dụng global sensor objects)
 * @output   : float — giá trị đọc được, NaN nếu lỗi
 * @lienquan : src/config.h, src/main.cpp
 * @alias    : sensor, dht11, ds18b20, temperature, humidity
 */

#include "sensors.h"
#include "config.h"
#include <DHT.h>
#include <OneWire.h>
#include <DallasTemperature.h>

// ── Khởi tạo đối tượng cảm biến ──────────────────────────────
static DHT           dht(DHT11_PIN, DHT_TYPE);
static OneWire       oneWire(DS18B20_PIN);
static DallasTemperature ds18b20(&oneWire);

/**
 * Khởi tạo tất cả cảm biến — gọi trong setup()
 */
void sensors_init() {
    Serial.println("[Sensor] Khởi tạo DHT11...");
    dht.begin();
    
    Serial.println("[Sensor] Khởi tạo DS18B20...");
    ds18b20.begin();
    
    // Đặt độ phân giải 12-bit (0.0625°C precision, ~750ms conversion)
    ds18b20.setResolution(12);
    // Không blocking — đọc async
    ds18b20.setWaitForConversion(false);
    
    Serial.printf("[Sensor] Phát hiện %d cảm biến DS18B20\n", 
                  ds18b20.getDeviceCount());
}

/**
 * Đọc nhiệt độ không khí từ DHT11
 * @output float — nhiệt độ °C, NaN nếu đọc lỗi
 */
float sensors_read_temp_air() {
    float temp = dht.readTemperature();
    if (isnan(temp)) {
        Serial.println("[Sensor] Lỗi đọc DHT11 nhiệt độ");
        return NAN;
    }
    return temp;
}

/**
 * Đọc độ ẩm không khí từ DHT11
 * @output float — độ ẩm %, NaN nếu đọc lỗi
 */
float sensors_read_humidity() {
    float hum = dht.readHumidity();
    if (isnan(hum)) {
        Serial.println("[Sensor] Lỗi đọc DHT11 độ ẩm");
        return NAN;
    }
    return hum;
}

/**
 * Đọc nhiệt độ nước từ DS18B20 (sensor đầu tiên trên bus)
 * Phải gọi sensors_request_water_temp() trước 750ms
 * @output float — nhiệt độ °C, NAN nếu lỗi
 */
void sensors_request_water_temp() {
    ds18b20.requestTemperatures();  // Bắt đầu conversion (non-blocking)
}

float sensors_read_temp_water() {
    float temp = ds18b20.getTempCByIndex(0);
    
    // -127°C = lỗi không có pullup resistor hoặc mất kết nối
    if (temp == DEVICE_DISCONNECTED_C || temp == -127.0f) {
        Serial.println("[Sensor] Lỗi DS18B20: Kiểm tra điện trở 4.7kΩ!");
        return NAN;
    }
    
    // Validate range hợp lý
    if (temp < SENSOR_TEMP_WATER_MIN || temp > SENSOR_TEMP_WATER_MAX) {
        Serial.printf("[Sensor] DS18B20 ngoài range: %.2f°C\n", temp);
        return NAN;
    }
    
    return temp;
}

/**
 * Validate dữ liệu cảm biến — kiểm tra range hợp lý
 * @input  value (float) — giá trị cần kiểm tra
 * @input  min (float)   — giới hạn dưới
 * @input  max (float)   — giới hạn trên
 * @output bool — true nếu hợp lệ
 */
bool sensors_validate(float value, float min, float max) {
    return !isnan(value) && value >= min && value <= max;
}
