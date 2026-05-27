#!/bin/bash
# ==============================================================
# @nhom      : cuaLot-system / Scripts
# @chucnang  : Script test kết nối end-to-end Phase 1
#              Kiểm tra: MQTT broker → Sensor Service → InfluxDB
# @alias     : test, e2e, verify, phase1
# ==============================================================

set -e
source .env 2>/dev/null || true

echo "================================================"
echo "  cuaLot IoT — End-to-End Test Phase 1"
echo "================================================"
echo ""

BROKER="${MQTT_BROKER_HOST:-nghiadev.click}"
MQTT_PORT="${MQTT_BROKER_PORT:-8883}"
MQTT_USER="${MQTT_USER:-backend_server}"
MQTT_PASS="${MQTT_PASS:-}"
MQTT_TLS="${MQTT_TLS:-true}"
MQTT_TLS_CA_CERT="${MQTT_TLS_CA_CERT:-/etc/ssl/certs/ca-certificates.crt}"
SENSOR_URL="http://localhost:8002"
INFLUX_URL="http://localhost:8086"
DEVICE_ID="esp32cam_test_001"

MQTT_TLS_ARGS=()
if [[ "${MQTT_TLS,,}" == "true" || "${MQTT_TLS}" == "1" ]]; then
    MQTT_TLS_ARGS=(--cafile "$MQTT_TLS_CA_CERT")
fi

if command -v mosquitto_pub >/dev/null 2>&1; then
    MQTT_PUB_CMD=(mosquitto_pub)
else
    MQTT_PUB_CMD=(docker compose exec -T -e MQTT_PASS mosquitto mosquitto_pub)
fi

# ── Test 1: MQTT Broker ───────────────────────────────────────
echo "[Test 1] Kiểm tra MQTT Broker..."
if "${MQTT_PUB_CMD[@]}" -h "$BROKER" -p "$MQTT_PORT" "${MQTT_TLS_ARGS[@]}" \
    -u "$MQTT_USER" -P "$MQTT_PASS" \
    -t "cuaLot/${DEVICE_ID}/sensor/dht11" \
    -m '{"temp_air":28.5,"humidity":72.3,"ts":1234567890}' 2>/dev/null; then
    echo "[✓] MQTT publish thành công"
else
    echo "[✗] MQTT publish thất bại — kiểm tra broker và credentials"
fi

# ── Test 2: Sensor Service health ────────────────────────────
echo ""
echo "[Test 2] Kiểm tra Sensor Service health..."
STATUS=$(curl -s -o /dev/null -w "%{http_code}" "${SENSOR_URL}/health")
if [ "$STATUS" = "200" ]; then
    echo "[✓] Sensor Service đang chạy (HTTP 200)"
else
    echo "[✗] Sensor Service không phản hồi (HTTP ${STATUS})"
fi

# ── Test 3: Publish mock sensor data ─────────────────────────
echo ""
echo "[Test 3] Publish dữ liệu cảm biến mẫu..."
sleep 1  # Chờ MQTT message được xử lý

"${MQTT_PUB_CMD[@]}" -h "$BROKER" -p "$MQTT_PORT" "${MQTT_TLS_ARGS[@]}" \
    -u "$MQTT_USER" -P "$MQTT_PASS" \
    -t "cuaLot/${DEVICE_ID}/sensor/water" \
    -m "{\"temp_water\":27.1,\"ts\":$(date +%s)}" 2>/dev/null && \
    echo "[✓] Publish nhiệt độ nước OK"

# ── Test 4: Query Sensor Service REST API ────────────────────
echo ""
echo "[Test 4] Query REST API Sensor Service..."
sleep 2  # Chờ service xử lý MQTT message

RESP=$(curl -s "${SENSOR_URL}/api/v1/sensors/${DEVICE_ID}/latest")
if echo "$RESP" | grep -q "device_id"; then
    echo "[✓] REST API trả về dữ liệu:"
    echo "    $RESP" | python3 -m json.tool 2>/dev/null || echo "    $RESP"
else
    echo "[!] Chưa có dữ liệu (có thể cần chờ thêm)"
    echo "    Response: $RESP"
fi

# ── Test 5: InfluxDB health ───────────────────────────────────
echo ""
echo "[Test 5] Kiểm tra InfluxDB..."
INFLUX_STATUS=$(curl -s -o /dev/null -w "%{http_code}" "${INFLUX_URL}/ping")
if [ "$INFLUX_STATUS" = "204" ]; then
    echo "[✓] InfluxDB đang chạy"
else
    echo "[✗] InfluxDB không phản hồi (HTTP ${INFLUX_STATUS})"
fi

echo ""
echo "================================================"
echo "  Test Phase 1 hoàn tất!"
echo "================================================"
