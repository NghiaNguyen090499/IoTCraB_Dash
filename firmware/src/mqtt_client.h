/**
 * @nhom     : cuaLot-system / Firmware / ESP32-CAM
 * @chucnang : Header file cho mqtt_client.cpp
 * @lienquan : src/mqtt_client.cpp, src/main.cpp
 * @alias    : mqtt, header
 */

#pragma once

#include <Arduino.h>

void mqtt_init();
void mqtt_loop();

bool mqtt_publish_dht11(float temp_air, float humidity);
bool mqtt_publish_water_temp(float temp_water);
bool mqtt_publish_image(uint8_t* data, size_t length);
bool mqtt_publish_status(bool online);
bool mqtt_is_connected();
