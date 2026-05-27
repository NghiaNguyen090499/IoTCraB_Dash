/**
 * @nhom     : cuaLot-system / Firmware / ESP32 DevKit V1
 * @chucnang : Test đọc cảm biến DS18B20 — in nhiệt độ nước ra Serial Monitor
 *             Board: ESP32 DevKit V1
 *             Chân DATA: GPIO19 / D19
 * @lienquan : platformio.ini (env:esp32_ds18b20_test)
 */

#include <Arduino.h>
#include <OneWire.h>
#include <DallasTemperature.h>

#define ONE_WIRE_BUS 19
#define READ_INTERVAL_MS 2000

OneWire oneWire(ONE_WIRE_BUS);
DallasTemperature ds18b20(&oneWire);

unsigned long readCount = 0;

void setup() {
  Serial.begin(115200);
  delay(1000);

  Serial.println();
  Serial.println("==============================================");
  Serial.println("  cuaLot - TEST DS18B20");
  Serial.println("  Board : ESP32 DevKit V1");
  Serial.printf("  DATA  : GPIO%d / D19\n", ONE_WIRE_BUS);
  Serial.println("  Pullup: 4.7k recommended, 10k ok for short wire");
  Serial.println("==============================================");
  Serial.println();

  ds18b20.begin();
  ds18b20.setResolution(12);

  int count = ds18b20.getDeviceCount();
  Serial.printf("[DS18B20] So cam bien phat hien: %d\n", count);
  if (count == 0) {
    Serial.println("[DS18B20] Chua thay cam bien. Kiem tra DATA, VCC, GND va dien tro pull-up.");
  }
  Serial.println();
}

void loop() {
  readCount++;

  Serial.printf("[#%lu] Dang doc DS18B20...\n", readCount);
  ds18b20.requestTemperatures();

  float tempC = ds18b20.getTempCByIndex(0);

  if (tempC == DEVICE_DISCONNECTED_C || tempC == -127.0f) {
    Serial.println("  Loi: khong doc duoc cam bien (-127 C).");
    Serial.println("  Goi y: DATA -> D19/GPIO19, VCC -> 3V3, GND -> GND, pull-up DATA -> 3V3.");
  } else if (tempC == 85.0f) {
    Serial.println("  Canh bao: 85 C thuong la gia tri khoi dong. Neu lap lai, kiem tra day/pull-up.");
  } else {
    Serial.printf("  Nhiet do nuoc: %.2f C\n", tempC);
  }

  Serial.println();
  delay(READ_INTERVAL_MS);
}
