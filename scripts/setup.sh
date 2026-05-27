#!/bin/bash
# ==============================================================
# @nhom      : cuaLot-system / Scripts
# @chucnang  : Script setup ban đầu — tạo MQTT passwords,
#              copy .env, tạo certs tự ký cho development
# @lienquan  : docker-compose.yml, .env.example, mosquitto/passwd
# @alias     : setup, init, install, bootstrap
# ==============================================================

set -e

echo "================================================"
echo "  cuaLot IoT System — Setup Script"
echo "================================================"
echo ""

# ── Bước 1: Copy .env.example → .env ─────────────────────────
if [ ! -f ".env" ]; then
    cp .env.example .env
    echo "[✓] Đã tạo file .env từ .env.example"
    echo "    ⚠️  Vui lòng cập nhật các giá trị trong .env trước khi chạy!"
else
    echo "[i] File .env đã tồn tại — bỏ qua"
fi

# ── Bước 2: Tạo MQTT passwords ───────────────────────────────
echo ""
echo "[*] Tạo MQTT password file..."

if command -v mosquitto_passwd &> /dev/null; then
    # Đọc passwords từ .env
    source .env 2>/dev/null || true

    set_env_value() {
        local key="$1"
        local value="$2"
        if grep -q "^${key}=" .env; then
            local tmp
            tmp="$(mktemp)"
            awk -v key="$key" -v value="$value" '
                BEGIN { replaced = 0 }
                $0 ~ "^" key "=" { print key "=" value; replaced = 1; next }
                { print }
                END { if (!replaced) print key "=" value }
            ' .env > "$tmp"
            mv "$tmp" .env
        else
            printf "\n%s=%s\n" "$key" "$value" >> .env
        fi
    }

    ensure_secret() {
        local key="$1"
        local value="${!key:-}"
        case "$value" in
            ""|CHANGE_ME*|YOUR_*|changeme*)
                value="$(openssl rand -hex 24)"
                set_env_value "$key" "$value"
                export "$key=$value"
                ;;
        esac
    }

    ensure_secret MQTT_PASS
    ensure_secret MQTT_DASH_PASS
    ensure_secret MQTT_ESP32CAM_PASS
    ensure_secret MQTT_ESP32_DEVKIT_PASS
    ensure_secret MQTT_ESP32_SIM_PASS

    MQTT_BACKEND_PASS="$MQTT_PASS"

    # Tạo password file
    mosquitto_passwd -b -c mosquitto/passwd esp32cam_001        "$MQTT_ESP32CAM_PASS"
    mosquitto_passwd -b    mosquitto/passwd esp32_devkit_001    "$MQTT_ESP32_DEVKIT_PASS"
    mosquitto_passwd -b    mosquitto/passwd esp32devkit_sim_001 "$MQTT_ESP32_SIM_PASS"
    mosquitto_passwd -b    mosquitto/passwd backend_server    "$MQTT_BACKEND_PASS"
    mosquitto_passwd -b    mosquitto/passwd dashboard_client  "$MQTT_DASH_PASS"

    echo "[✓] Đã tạo mosquitto/passwd"
else
    echo "[!] mosquitto_passwd không tìm thấy"
    echo "    Dùng Docker để tạo: docker run --rm eclipse-mosquitto:2 mosquitto_passwd -b -c /tmp/passwd esp32cam_001 <password>"
    echo "    Hoặc cài: brew install mosquitto (macOS)"
fi

# ── Bước 3: Tạo self-signed SSL cert (development) ───────────
echo ""
echo "[*] Tạo SSL certificates cho development..."
mkdir -p nginx/certs mosquitto/certs

if [ ! -f "nginx/certs/cert.pem" ]; then
    openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
        -keyout nginx/certs/key.pem \
        -out nginx/certs/cert.pem \
        -subj "/C=VN/ST=HCM/L=HCM/O=cuaLot/CN=localhost" 2>/dev/null
    echo "[✓] Đã tạo self-signed SSL cert (365 ngày)"
else
    echo "[i] SSL cert đã tồn tại — bỏ qua"
fi

# ── Bước 4: Tạo thư mục models ───────────────────────────────
mkdir -p models
echo "[✓] Thư mục models/ đã sẵn sàng"
echo "    Đặt file cua_lot_detection.onnx vào đây khi có model"

# ── Bước 5: Kiểm tra Docker ──────────────────────────────────
echo ""
echo "[*] Kiểm tra Docker..."
if command -v docker &> /dev/null && command -v docker-compose &> /dev/null; then
    echo "[✓] Docker $(docker --version | cut -d' ' -f3 | tr -d ',')"
    echo "[✓] Docker Compose $(docker-compose --version | cut -d' ' -f4 | tr -d ',')"
else
    echo "[!] Docker hoặc Docker Compose chưa cài. Cài tại: https://docs.docker.com/get-docker/"
fi

echo ""
echo "================================================"
echo "  Setup hoàn tất!"
echo ""
echo "  Bước tiếp theo:"
echo "  1. Cập nhật .env với thông tin thực"
echo "  2. Chạy: docker-compose up -d"
echo "  3. Truy cập dashboard: http://localhost:3000"
echo "================================================"
