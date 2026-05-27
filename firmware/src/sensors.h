/**
 * @nhom     : cuaLot-system / Firmware / ESP32-CAM
 * @chucnang : Header file cho sensors.cpp
 * @lienquan : src/sensors.cpp, src/main.cpp
 * @alias    : sensor, header
 */

#pragma once

#include <Arduino.h>

// Khởi tạo tất cả cảm biến
void sensors_init();

// DHT11
float sensors_read_temp_air();
float sensors_read_humidity();

// DS18B20
void  sensors_request_water_temp();   // Bắt đầu conversion (gọi trước ~750ms)
float sensors_read_temp_water();      // Lấy kết quả sau khi conversion xong

// Validation
bool sensors_validate(float value, float min, float max);
