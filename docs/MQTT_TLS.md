# MQTT TLS

Hệ thống dùng MQTT TLS trên `8883` cho ESP32 và backend services. Dashboard đi qua `wss://<domain>/mqtt`, được nginx terminate TLS rồi proxy nội bộ tới Mosquitto WebSocket.

## Cấu hình chính

- Mosquitto TLS listener: `8883`
- Firmware MQTT host: `nghiadev.click`
- Firmware MQTT port: `8883`
- ESP32 CA: `firmware/src/certs.h` dùng ISRG Root X1
- Backend env:
  - `MQTT_BROKER_HOST=nghiadev.click`
  - `MQTT_BROKER_PORT=8883`
  - `MQTT_TLS=true`
  - `MQTT_TLS_CA_CERT=/etc/ssl/certs/ca-certificates.crt`

Không dùng `client.setInsecure()` trong firmware production.

## Sau khi cấp hoặc renew Let's Encrypt

```bash
./scripts/sync_mqtt_certs.sh
docker compose restart mosquitto
docker exec cuaLot-nginx nginx -s reload
```

`scripts/renew_https.sh` đã gọi đồng bộ cert MQTT và restart Mosquitto sau khi renew.

## Kiểm tra nhanh

```bash
mosquitto_pub -h nghiadev.click -p 8883 \
  --cafile /etc/ssl/certs/ca-certificates.crt \
  -u backend_server -P "$MQTT_PASS" \
  -t cuaLot/health -m ok
```
