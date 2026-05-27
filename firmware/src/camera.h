/**
 * @nhom     : cuaLot-system / Firmware / ESP32-CAM
 * @chucnang : Header file cho camera.cpp
 * @lienquan : src/camera.cpp, src/main.cpp
 * @alias    : camera, header
 */

#pragma once

#include <Arduino.h>
#include "esp_camera.h"

bool          camera_init();
camera_fb_t*  camera_capture();
void          camera_fb_return(camera_fb_t* fb);
bool          camera_apply_settings(const char* framesize, int quality);
