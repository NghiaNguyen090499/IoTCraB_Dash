#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

if [ -f .env ]; then
    set -a
    # shellcheck disable=SC1091
    source .env
    set +a
fi

PUBLIC_HOST="${PUBLIC_HOST:-nghiadev.click}"
LE_DIR="nginx/letsencrypt/live/${PUBLIC_HOST}"
MQTT_CERT_DIR="mosquitto/certs"
MOSQUITTO_CERT_UID="${MOSQUITTO_CERT_UID:-1883}"
MOSQUITTO_CERT_GID="${MOSQUITTO_CERT_GID:-1883}"

if [ ! -f "${LE_DIR}/fullchain.pem" ] || [ ! -f "${LE_DIR}/privkey.pem" ]; then
    echo "[MQTT TLS] Missing Let's Encrypt certs in ${LE_DIR}" >&2
    exit 1
fi

mkdir -p "${MQTT_CERT_DIR}"
install -m 0644 "${LE_DIR}/fullchain.pem" "${MQTT_CERT_DIR}/fullchain.pem"
install -m 0640 "${LE_DIR}/privkey.pem" "${MQTT_CERT_DIR}/privkey.pem"

if chown "${MOSQUITTO_CERT_UID}:${MOSQUITTO_CERT_GID}" \
    "${MQTT_CERT_DIR}/fullchain.pem" "${MQTT_CERT_DIR}/privkey.pem" 2>/dev/null; then
    chmod 0644 "${MQTT_CERT_DIR}/fullchain.pem"
    chmod 0640 "${MQTT_CERT_DIR}/privkey.pem"
else
    chmod 0644 "${MQTT_CERT_DIR}/fullchain.pem" "${MQTT_CERT_DIR}/privkey.pem"
    echo "[MQTT TLS] Could not chown certs; privkey is world-readable for container access." >&2
fi

echo "[MQTT TLS] Synced certs for ${PUBLIC_HOST} into ${MQTT_CERT_DIR}"
