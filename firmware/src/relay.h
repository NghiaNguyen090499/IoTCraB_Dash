/**
 * @nhom     : cuaLot-system / Firmware / ESP32-CAM
 * @chucnang : Header file cho relay.cpp
 * @lienquan : src/relay.cpp, src/main.cpp
 * @alias    : relay, header
 */

#pragma once

#include <Arduino.h>

void   relay_init();
bool   relay_set(int channel, bool state);
bool   relay_handle_command(const char* payload);
String relay_get_status_json();
bool   relay_get_state(int channel);
