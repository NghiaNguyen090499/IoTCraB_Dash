/**
 * @nhom     : cuaLot-system / Firmware / ESP32-CAM
 * @chucnang : Header file cho ir_led.cpp
 * @lienquan : src/ir_led.cpp, src/main.cpp
 * @alias    : ir, led, header
 */

#pragma once

#include <Arduino.h>

void ir_led_init();
void ir_led_set_brightness(int brightness);
bool ir_led_handle_command(const char* payload);
int  ir_led_get_brightness();
void ir_led_off();
