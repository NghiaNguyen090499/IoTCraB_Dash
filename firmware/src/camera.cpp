/**
 * @nhom     : cuaLot-system / Firmware / ESP32-CAM
 * @chucnang : Điều khiển camera OV2640 — chụp ảnh JPEG, encode
 *             - Hỗ trợ SVGA (800x600) và UXGA (1600x1200)
 *             - Trả về frame buffer để publish qua MQTT
 * @input    : Không (dùng global camera handle)
 * @output   : camera_fb_t* — frame buffer (phải gọi esp_camera_fb_return sau dùng)
 * @lienquan : src/config.h, src/main.cpp
 * @alias    : camera, ov2640, jpeg, capture, esp_camera
 */

#include "camera.h"
#include "config.h"
#include "esp_camera.h"
#include <string.h>

// ==============================================================
// Pin mapping cho AI-Thinker ESP32-CAM
// (Cố định theo phần cứng, không thay đổi)
// ==============================================================
#define CAM_PIN_PWDN    32
#define CAM_PIN_RESET   -1   // Software reset
#define CAM_PIN_XCLK    0
#define CAM_PIN_SIOD    26
#define CAM_PIN_SIOC    27
#define CAM_PIN_D7      35
#define CAM_PIN_D6      34
#define CAM_PIN_D5      39
#define CAM_PIN_D4      36
#define CAM_PIN_D3      21
#define CAM_PIN_D2      19
#define CAM_PIN_D1      18
#define CAM_PIN_D0      5
#define CAM_PIN_VSYNC   25
#define CAM_PIN_HREF    23
#define CAM_PIN_PCLK    22

/**
 * Khởi tạo camera OV2640 — gọi trong setup()
 * @output bool — true nếu khởi tạo thành công
 */
bool camera_init() {
    camera_config_t config;
    
    // Cấu hình pin
    config.ledc_channel = LEDC_CHANNEL_0;
    config.ledc_timer   = LEDC_TIMER_0;
    config.pin_d0       = CAM_PIN_D0;
    config.pin_d1       = CAM_PIN_D1;
    config.pin_d2       = CAM_PIN_D2;
    config.pin_d3       = CAM_PIN_D3;
    config.pin_d4       = CAM_PIN_D4;
    config.pin_d5       = CAM_PIN_D5;
    config.pin_d6       = CAM_PIN_D6;
    config.pin_d7       = CAM_PIN_D7;
    config.pin_xclk     = CAM_PIN_XCLK;
    config.pin_pclk     = CAM_PIN_PCLK;
    config.pin_vsync    = CAM_PIN_VSYNC;
    config.pin_href     = CAM_PIN_HREF;
    config.pin_sscb_sda = CAM_PIN_SIOD;
    config.pin_sscb_scl = CAM_PIN_SIOC;
    config.pin_pwdn     = CAM_PIN_PWDN;
    config.pin_reset    = CAM_PIN_RESET;
    
    // Cấu hình hình ảnh
    config.xclk_freq_hz = 20000000;           // 20MHz XCLK
    config.pixel_format = PIXFORMAT_JPEG;      // Encode JPEG trực tiếp
    config.frame_size   = CAMERA_FRAMESIZE;    // Từ config.h
    config.jpeg_quality = CAMERA_JPEG_QUALITY;
    
    // PSRAM cho buffer ảnh lớn
    if (psramFound()) {
        config.fb_count  = 2;          // Double buffering với PSRAM
        config.fb_location = CAMERA_FB_IN_PSRAM;
        config.grab_mode   = CAMERA_GRAB_LATEST;  // Luôn lấy frame mới nhất
        Serial.println("[Camera] Dùng PSRAM cho frame buffer");
    } else {
        config.fb_count  = 1;
        config.fb_location = CAMERA_FB_IN_DRAM;
        // Giảm chất lượng nếu không có PSRAM
        config.frame_size   = FRAMESIZE_CIF;   // 400x296 — nhỏ hơn
        config.jpeg_quality = 20;
        Serial.println("[Camera] Không có PSRAM — giảm resolution");
    }
    
    // Khởi tạo camera driver
    esp_err_t err = esp_camera_init(&config);
    if (err != ESP_OK) {
        Serial.printf("[Camera] Lỗi khởi tạo: 0x%x\n", err);
        return false;
    }
    
    // Tinh chỉnh sensor settings
    sensor_t* s = esp_camera_sensor_get();
    if (s != nullptr) {
        s->set_brightness(s, CAMERA_BRIGHTNESS);
        s->set_saturation(s, 0);
        s->set_gainceiling(s, GAINCEILING_4X);
        // Bật AWB (Auto White Balance) — phù hợp ánh sáng IR
        s->set_awb_gain(s, 1);
        s->set_whitebal(s, 1);
    }
    
    Serial.println("[Camera] Khởi tạo OK");
    return true;
}

/**
 * Chụp ảnh JPEG
 * @output camera_fb_t* — frame buffer, NULL nếu lỗi
 *         QUAN TRỌNG: Phải gọi camera_fb_return() sau khi dùng xong!
 */
camera_fb_t* camera_capture() {
    camera_fb_t* fb = esp_camera_fb_get();
    
    if (!fb) {
        Serial.println("[Camera] Lỗi chụp ảnh — fb_get trả NULL");
        return nullptr;
    }
    
    if (fb->format != PIXFORMAT_JPEG) {
        Serial.println("[Camera] Frame không phải JPEG format");
        esp_camera_fb_return(fb);
        return nullptr;
    }
    
    Serial.printf("[Camera] Chụp OK — %zu bytes, %dx%d\n",
                  fb->len, fb->width, fb->height);
    return fb;
}

/**
 * Trả về frame buffer sau khi đã dùng xong
 * @input fb (camera_fb_t*) — frame buffer cần trả
 */
void camera_fb_return(camera_fb_t* fb) {
    if (fb != nullptr) {
        esp_camera_fb_return(fb);
    }
}

static bool parse_framesize(const char* value, framesize_t* out) {
    if (value == nullptr || out == nullptr) return false;

    if (strcmp(value, "QQVGA") == 0) *out = FRAMESIZE_QQVGA;
    else if (strcmp(value, "QVGA") == 0) *out = FRAMESIZE_QVGA;
    else if (strcmp(value, "CIF") == 0) *out = FRAMESIZE_CIF;
    else if (strcmp(value, "VGA") == 0) *out = FRAMESIZE_VGA;
    else if (strcmp(value, "SVGA") == 0) *out = FRAMESIZE_SVGA;
    else if (strcmp(value, "XGA") == 0) *out = FRAMESIZE_XGA;
    else return false;

    return true;
}

bool camera_apply_settings(const char* framesize, int quality) {
    sensor_t* s = esp_camera_sensor_get();
    if (s == nullptr) {
        Serial.println("[Camera] Không lấy được sensor handle");
        return false;
    }

    bool ok = true;

    if (framesize != nullptr && strlen(framesize) > 0) {
        framesize_t parsed;
        if (parse_framesize(framesize, &parsed)) {
            ok = s->set_framesize(s, parsed) == 0 && ok;
            Serial.printf("[Camera] Framesize -> %s\n", framesize);
        } else {
            Serial.printf("[Camera] Framesize không hợp lệ: %s\n", framesize);
            ok = false;
        }
    }

    if (quality >= 4 && quality <= 63) {
        ok = s->set_quality(s, quality) == 0 && ok;
        Serial.printf("[Camera] JPEG quality -> %d\n", quality);
    }

    return ok;
}
