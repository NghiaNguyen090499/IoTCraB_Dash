/**
 * HTTP image uploader for ESP32-CAM.
 *
 * MQTT remains responsible for control/status messages. JPEG frames are sent
 * via HTTP so camera quality is not constrained by PubSubClient's packet buffer.
 */

#include "http_upload.h"
#include "config.h"
#include "certs.h"
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>

bool http_upload_image(uint8_t* data, size_t length) {
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("[HTTP] Bỏ qua upload ảnh — WiFi chưa kết nối");
        return false;
    }

    if (data == nullptr || length == 0) {
        Serial.println("[HTTP] Bỏ qua upload ảnh — buffer rỗng");
        return false;
    }

    WiFiClientSecure client;
    client.setCACert(ISRG_ROOT_X1_CA);
    client.setHandshakeTimeout(15);

    HTTPClient http;
    http.setTimeout(20000);

    Serial.printf("[HTTP] Upload ảnh %zu bytes -> %s\n", length, VISION_UPLOAD_URL);
    Serial.printf("[HTTP] Heap trước upload ảnh: %u bytes\n", ESP.getFreeHeap());

    if (!http.begin(client, VISION_UPLOAD_URL)) {
        Serial.println("[HTTP] Không khởi tạo được request");
        return false;
    }

    http.addHeader("Content-Type", "image/jpeg");
    http.addHeader("X-Device-ID", DEVICE_ID);
    http.addHeader("X-Device-Token", VISION_UPLOAD_TOKEN);

    int code = http.POST(data, length);
    String response = http.getString();
    http.end();

    if (code >= 200 && code < 300) {
        Serial.printf("[HTTP] Upload OK — status=%d, response=%s\n", code, response.c_str());
        return true;
    }

    Serial.printf("[HTTP] Upload lỗi — status=%d, response=%s\n", code, response.c_str());
    return false;
}
