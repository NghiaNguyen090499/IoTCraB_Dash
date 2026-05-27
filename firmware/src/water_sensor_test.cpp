/**
 * @nhom     : cuaLot-system / Firmware / ESP32 DevKit V1
 * @chucnang : Test Water Sensor — đọc tín hiệu SIG dạng analog trên GPIO32 / D32
 *             Board: ESP32 DevKit V1
 *             Chân SIG: GPIO32 / D32
 * @lienquan : platformio.ini (env:esp32_water_sensor_test)
 */

#include <Arduino.h>

#define WATER_SENSOR_PIN 32
#define READ_INTERVAL_MS 500
#define WATER_THRESHOLD 1200

unsigned long readCount = 0;

void setup() {
  Serial.begin(115200);
  delay(1000);

  pinMode(WATER_SENSOR_PIN, INPUT);
  analogReadResolution(12);
  analogSetPinAttenuation(WATER_SENSOR_PIN, ADC_11db);

  Serial.println();
  Serial.println("==============================================");
  Serial.println("  cuaLot - TEST WATER SENSOR");
  Serial.println("  Board : ESP32 DevKit V1");
  Serial.printf("  SIG   : GPIO%d / D32\n", WATER_SENSOR_PIN);
  Serial.println("  Mode  : analogRead 0-4095");
  Serial.printf("  Threshold tam: %d\n", WATER_THRESHOLD);
  Serial.println("==============================================");
  Serial.println();
}

void loop() {
  readCount++;

  int analogValue = analogRead(WATER_SENSOR_PIN);
  int digitalValue = digitalRead(WATER_SENSOR_PIN);
  const char* state = analogValue >= WATER_THRESHOLD ? "WET" : "DRY";

  Serial.printf("[#%lu] SIG analog: %4d / 4095 | digital: %s (%d) | state: %s\n",
                readCount,
                analogValue,
                digitalValue == HIGH ? "HIGH" : "LOW",
                digitalValue,
                state);

  delay(READ_INTERVAL_MS);
}
