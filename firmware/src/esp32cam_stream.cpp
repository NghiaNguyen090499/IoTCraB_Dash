/**
 * ESP32-CAM camera tuning firmware.
 *
 * Opens a local web UI:
 *   http://<esp32-ip>/        controls + stream preview
 *   http://<esp32-ip>/capture single JPEG
 *   http://<esp32-ip>:81/stream MJPEG stream
 *
 * This build is intentionally separate from MQTT firmware so camera settings
 * can be tuned before sending frames to the cloud pipeline.
 */

#include <Arduino.h>
#include <WiFi.h>
#include "esp_camera.h"
#include "esp_http_server.h"
#include "secrets.h"

// AI-Thinker ESP32-CAM pin mapping.
#define CAM_PIN_PWDN    32
#define CAM_PIN_RESET   -1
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

#define FLASH_LED_PIN   4
#define FLASH_LED_CH    3
#define WIFI_TIMEOUT_MS 20000

static httpd_handle_t camera_httpd = nullptr;
static httpd_handle_t stream_httpd = nullptr;
static int flash_value = 0;

static const char INDEX_HTML[] PROGMEM = R"rawliteral(
<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>ESP32-CAM Tuning</title>
  <style>
    :root { color-scheme: dark; font-family: Arial, sans-serif; }
    body { margin: 0; background: #111; color: #eee; }
    main { display: grid; grid-template-columns: minmax(0, 1fr) 340px; min-height: 100vh; }
    .view { display: grid; place-items: center; background: #050505; padding: 16px; }
    img { width: 100%; max-height: 96vh; object-fit: contain; }
    aside { padding: 16px; background: #1b1b1b; overflow: auto; }
    h1 { font-size: 20px; margin: 0 0 12px; }
    label { display: grid; gap: 6px; margin: 12px 0; font-size: 13px; color: #ccc; }
    input, select, button { width: 100%; box-sizing: border-box; }
    input[type="range"] { accent-color: #4fb3ff; }
    select, button { padding: 9px; background: #2b2b2b; color: #fff; border: 1px solid #444; border-radius: 6px; }
    button { cursor: pointer; }
    .row { display: grid; grid-template-columns: 1fr auto; gap: 10px; align-items: center; }
    .value { font-variant-numeric: tabular-nums; color: #9bd1ff; }
    @media (max-width: 820px) { main { grid-template-columns: 1fr; } img { max-height: 58vh; } }
  </style>
</head>
<body>
  <main>
    <section class="view">
      <img id="stream" alt="ESP32-CAM stream">
    </section>
    <aside>
      <h1>ESP32-CAM Tuning</h1>
      <button onclick="snapshot()">Open still image</button>
      <label>Frame size
        <select id="framesize" onchange="setv('framesize', this.value)">
          <option value="5">QVGA 320x240</option>
          <option value="6">CIF 400x296</option>
          <option value="7">VGA 640x480</option>
          <option value="8">SVGA 800x600</option>
          <option value="9">XGA 1024x768</option>
        </select>
      </label>
      <div id="controls"></div>
    </aside>
  </main>
  <script>
    const defs = [
      ['quality', 'JPEG quality', 4, 63, 1],
      ['brightness', 'Brightness', -2, 2, 1],
      ['contrast', 'Contrast', -2, 2, 1],
      ['saturation', 'Saturation', -2, 2, 1],
      ['special_effect', 'Effect', 0, 6, 1],
      ['wb_mode', 'WB mode', 0, 4, 1],
      ['ae_level', 'AE level', -2, 2, 1],
      ['aec_value', 'AEC value', 0, 1200, 1],
      ['agc_gain', 'AGC gain', 0, 30, 1],
      ['gainceiling', 'Gain ceiling', 0, 6, 1],
      ['hmirror', 'Mirror', 0, 1, 1],
      ['vflip', 'Flip', 0, 1, 1],
      ['awb', 'AWB', 0, 1, 1],
      ['awb_gain', 'AWB gain', 0, 1, 1],
      ['aec', 'AEC', 0, 1, 1],
      ['aec2', 'AEC DSP', 0, 1, 1],
      ['agc', 'AGC', 0, 1, 1],
      ['bpc', 'BPC', 0, 1, 1],
      ['wpc', 'WPC', 0, 1, 1],
      ['raw_gma', 'Raw GMA', 0, 1, 1],
      ['lenc', 'Lens correction', 0, 1, 1],
      ['dcw', 'DCW', 0, 1, 1],
      ['colorbar', 'Color bar', 0, 1, 1],
      ['flash', 'Flash LED', 0, 255, 1]
    ];

    const controls = document.getElementById('controls');
    defs.forEach(([id, title, min, max, step]) => {
      controls.insertAdjacentHTML('beforeend',
        `<label><div class="row"><span>${title}</span><span class="value" id="${id}v"></span></div>
         <input id="${id}" type="range" min="${min}" max="${max}" step="${step}"
                oninput="${id}v.textContent=this.value"
                onchange="setv('${id}', this.value)"></label>`);
    });

    async function setv(key, val) {
      await fetch(`/control?var=${encodeURIComponent(key)}&val=${encodeURIComponent(val)}`);
      if (key === 'framesize') setTimeout(restartStream, 400);
    }

    async function loadStatus() {
      const s = await (await fetch('/status')).json();
      Object.entries(s).forEach(([k, v]) => {
        const input = document.getElementById(k);
        const value = document.getElementById(k + 'v');
        if (input) input.value = v;
        if (value) value.textContent = v;
      });
    }

    function restartStream() {
      document.getElementById('stream').src = `http://${location.hostname}:81/stream?t=${Date.now()}`;
    }

    function snapshot() {
      window.open('/capture?t=' + Date.now(), '_blank');
    }

    restartStream();
    loadStatus();
  </script>
</body>
</html>
)rawliteral";

static void set_flash(int value) {
    flash_value = constrain(value, 0, 255);
    ledcWrite(FLASH_LED_CH, flash_value);
}

static bool camera_init_local() {
    camera_config_t config = {};
    config.ledc_channel = LEDC_CHANNEL_0;
    config.ledc_timer = LEDC_TIMER_0;
    config.pin_d0 = CAM_PIN_D0;
    config.pin_d1 = CAM_PIN_D1;
    config.pin_d2 = CAM_PIN_D2;
    config.pin_d3 = CAM_PIN_D3;
    config.pin_d4 = CAM_PIN_D4;
    config.pin_d5 = CAM_PIN_D5;
    config.pin_d6 = CAM_PIN_D6;
    config.pin_d7 = CAM_PIN_D7;
    config.pin_xclk = CAM_PIN_XCLK;
    config.pin_pclk = CAM_PIN_PCLK;
    config.pin_vsync = CAM_PIN_VSYNC;
    config.pin_href = CAM_PIN_HREF;
    config.pin_sccb_sda = CAM_PIN_SIOD;
    config.pin_sccb_scl = CAM_PIN_SIOC;
    config.pin_pwdn = CAM_PIN_PWDN;
    config.pin_reset = CAM_PIN_RESET;
    config.xclk_freq_hz = 20000000;
    config.pixel_format = PIXFORMAT_JPEG;
    config.frame_size = FRAMESIZE_QVGA;
    config.jpeg_quality = 18;
    config.fb_count = psramFound() ? 2 : 1;
    config.fb_location = psramFound() ? CAMERA_FB_IN_PSRAM : CAMERA_FB_IN_DRAM;
    config.grab_mode = CAMERA_GRAB_LATEST;

    esp_err_t err = esp_camera_init(&config);
    if (err != ESP_OK) {
        Serial.printf("[Camera] init failed: 0x%x\n", err);
        return false;
    }

    sensor_t* s = esp_camera_sensor_get();
    if (s) {
        s->set_brightness(s, 0);
        s->set_contrast(s, 0);
        s->set_saturation(s, 0);
        s->set_quality(s, 18);
        s->set_framesize(s, FRAMESIZE_QVGA);
        s->set_whitebal(s, 1);
        s->set_awb_gain(s, 1);
        s->set_gainceiling(s, GAINCEILING_4X);
    }

    Serial.printf("[Camera] init OK, PSRAM: %s\n", psramFound() ? "yes" : "no");
    return true;
}

static esp_err_t index_handler(httpd_req_t* req) {
    httpd_resp_set_type(req, "text/html");
    return httpd_resp_send(req, INDEX_HTML, HTTPD_RESP_USE_STRLEN);
}

static esp_err_t capture_handler(httpd_req_t* req) {
    camera_fb_t* fb = esp_camera_fb_get();
    if (!fb) {
        httpd_resp_send_500(req);
        return ESP_FAIL;
    }

    httpd_resp_set_type(req, "image/jpeg");
    httpd_resp_set_hdr(req, "Content-Disposition", "inline; filename=capture.jpg");
    esp_err_t res = httpd_resp_send(req, reinterpret_cast<const char*>(fb->buf), fb->len);
    esp_camera_fb_return(fb);
    return res;
}

static esp_err_t status_handler(httpd_req_t* req) {
    sensor_t* s = esp_camera_sensor_get();
    if (!s) {
        httpd_resp_send_500(req);
        return ESP_FAIL;
    }

    char json[640];
    snprintf(json, sizeof(json),
        "{\"framesize\":%d,\"quality\":%d,\"brightness\":%d,\"contrast\":%d,"
        "\"saturation\":%d,\"special_effect\":%d,\"wb_mode\":%d,\"awb\":%d,"
        "\"awb_gain\":%d,\"aec\":%d,\"aec2\":%d,\"ae_level\":%d,"
        "\"aec_value\":%d,\"agc\":%d,\"agc_gain\":%d,\"gainceiling\":%d,"
        "\"bpc\":%d,\"wpc\":%d,\"raw_gma\":%d,\"lenc\":%d,\"hmirror\":%d,"
        "\"vflip\":%d,\"dcw\":%d,\"colorbar\":%d,\"flash\":%d}",
        s->status.framesize, s->status.quality, s->status.brightness,
        s->status.contrast, s->status.saturation, s->status.special_effect,
        s->status.wb_mode, s->status.awb, s->status.awb_gain,
        s->status.aec, s->status.aec2, s->status.ae_level,
        s->status.aec_value, s->status.agc, s->status.agc_gain,
        s->status.gainceiling, s->status.bpc, s->status.wpc,
        s->status.raw_gma, s->status.lenc, s->status.hmirror,
        s->status.vflip, s->status.dcw, s->status.colorbar, flash_value);

    httpd_resp_set_type(req, "application/json");
    httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
    return httpd_resp_send(req, json, HTTPD_RESP_USE_STRLEN);
}

static esp_err_t control_handler(httpd_req_t* req) {
    char query[80] = {};
    char var[24] = {};
    char val[16] = {};

    if (httpd_req_get_url_query_str(req, query, sizeof(query)) != ESP_OK ||
        httpd_query_key_value(query, "var", var, sizeof(var)) != ESP_OK ||
        httpd_query_key_value(query, "val", val, sizeof(val)) != ESP_OK) {
        httpd_resp_send_404(req);
        return ESP_FAIL;
    }

    int v = atoi(val);
    sensor_t* s = esp_camera_sensor_get();
    int res = 0;

    if (!strcmp(var, "framesize")) res = s->set_framesize(s, static_cast<framesize_t>(v));
    else if (!strcmp(var, "quality")) res = s->set_quality(s, v);
    else if (!strcmp(var, "brightness")) res = s->set_brightness(s, v);
    else if (!strcmp(var, "contrast")) res = s->set_contrast(s, v);
    else if (!strcmp(var, "saturation")) res = s->set_saturation(s, v);
    else if (!strcmp(var, "special_effect")) res = s->set_special_effect(s, v);
    else if (!strcmp(var, "wb_mode")) res = s->set_wb_mode(s, v);
    else if (!strcmp(var, "awb")) res = s->set_whitebal(s, v);
    else if (!strcmp(var, "awb_gain")) res = s->set_awb_gain(s, v);
    else if (!strcmp(var, "aec")) res = s->set_exposure_ctrl(s, v);
    else if (!strcmp(var, "aec2")) res = s->set_aec2(s, v);
    else if (!strcmp(var, "ae_level")) res = s->set_ae_level(s, v);
    else if (!strcmp(var, "aec_value")) res = s->set_aec_value(s, v);
    else if (!strcmp(var, "agc")) res = s->set_gain_ctrl(s, v);
    else if (!strcmp(var, "agc_gain")) res = s->set_agc_gain(s, v);
    else if (!strcmp(var, "gainceiling")) res = s->set_gainceiling(s, static_cast<gainceiling_t>(v));
    else if (!strcmp(var, "bpc")) res = s->set_bpc(s, v);
    else if (!strcmp(var, "wpc")) res = s->set_wpc(s, v);
    else if (!strcmp(var, "raw_gma")) res = s->set_raw_gma(s, v);
    else if (!strcmp(var, "lenc")) res = s->set_lenc(s, v);
    else if (!strcmp(var, "hmirror")) res = s->set_hmirror(s, v);
    else if (!strcmp(var, "vflip")) res = s->set_vflip(s, v);
    else if (!strcmp(var, "dcw")) res = s->set_dcw(s, v);
    else if (!strcmp(var, "colorbar")) res = s->set_colorbar(s, v);
    else if (!strcmp(var, "flash")) set_flash(v);
    else res = -1;

    if (res) {
        httpd_resp_send_500(req);
        return ESP_FAIL;
    }

    httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
    return httpd_resp_send(req, "OK", 2);
}

static esp_err_t stream_handler(httpd_req_t* req) {
    static const char* boundary = "\r\n--frame\r\n";
    static const char* part_fmt = "Content-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n";

    httpd_resp_set_type(req, "multipart/x-mixed-replace;boundary=frame");
    httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");

    while (true) {
        camera_fb_t* fb = esp_camera_fb_get();
        if (!fb) {
            Serial.println("[Stream] capture failed");
            return ESP_FAIL;
        }

        char header[64];
        size_t header_len = snprintf(header, sizeof(header), part_fmt, fb->len);
        esp_err_t res = httpd_resp_send_chunk(req, boundary, strlen(boundary));
        if (res == ESP_OK) res = httpd_resp_send_chunk(req, header, header_len);
        if (res == ESP_OK) {
            res = httpd_resp_send_chunk(req, reinterpret_cast<const char*>(fb->buf), fb->len);
        }
        esp_camera_fb_return(fb);

        if (res != ESP_OK) {
            break;
        }

        delay(30);
    }

    return ESP_OK;
}

static void start_camera_server() {
    httpd_config_t config = HTTPD_DEFAULT_CONFIG();
    config.server_port = 80;
    config.ctrl_port = 32768;

    httpd_uri_t index_uri = { .uri = "/", .method = HTTP_GET, .handler = index_handler, .user_ctx = nullptr };
    httpd_uri_t capture_uri = { .uri = "/capture", .method = HTTP_GET, .handler = capture_handler, .user_ctx = nullptr };
    httpd_uri_t status_uri = { .uri = "/status", .method = HTTP_GET, .handler = status_handler, .user_ctx = nullptr };
    httpd_uri_t control_uri = { .uri = "/control", .method = HTTP_GET, .handler = control_handler, .user_ctx = nullptr };

    if (httpd_start(&camera_httpd, &config) == ESP_OK) {
        httpd_register_uri_handler(camera_httpd, &index_uri);
        httpd_register_uri_handler(camera_httpd, &capture_uri);
        httpd_register_uri_handler(camera_httpd, &status_uri);
        httpd_register_uri_handler(camera_httpd, &control_uri);
    }

    httpd_config_t stream_config = HTTPD_DEFAULT_CONFIG();
    stream_config.server_port = 81;
    stream_config.ctrl_port = 32769;

    httpd_uri_t stream_uri = { .uri = "/stream", .method = HTTP_GET, .handler = stream_handler, .user_ctx = nullptr };

    if (httpd_start(&stream_httpd, &stream_config) == ESP_OK) {
        httpd_register_uri_handler(stream_httpd, &stream_uri);
    }
}

static void wifi_connect() {
    Serial.printf("[WiFi] connecting to %s\n", SECRET_WIFI_SSID);
    WiFi.mode(WIFI_STA);
    WiFi.begin(SECRET_WIFI_SSID, SECRET_WIFI_PASS);

    unsigned long start = millis();
    while (WiFi.status() != WL_CONNECTED) {
        delay(500);
        Serial.print(".");
        if (millis() - start > WIFI_TIMEOUT_MS) {
            Serial.println("\n[WiFi] timeout, restart");
            ESP.restart();
        }
    }

    Serial.printf("\n[WiFi] connected, IP: %s, RSSI: %d dBm\n",
                  WiFi.localIP().toString().c_str(), WiFi.RSSI());
}

void setup() {
    Serial.begin(115200);
    delay(1000);

    ledcSetup(FLASH_LED_CH, 5000, 8);
    ledcAttachPin(FLASH_LED_PIN, FLASH_LED_CH);
    set_flash(0);

    Serial.println("==============================================");
    Serial.println("  ESP32-CAM Stream Tuning");
    Serial.println("==============================================");

    if (!camera_init_local()) {
        delay(3000);
        ESP.restart();
    }

    wifi_connect();
    start_camera_server();

    Serial.printf("[HTTP] UI      : http://%s/\n", WiFi.localIP().toString().c_str());
    Serial.printf("[HTTP] Stream  : http://%s:81/stream\n", WiFi.localIP().toString().c_str());
    Serial.printf("[HTTP] Capture : http://%s/capture\n", WiFi.localIP().toString().c_str());
}

void loop() {
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("[WiFi] disconnected, reconnecting");
        WiFi.reconnect();
    }
    delay(1000);
}
