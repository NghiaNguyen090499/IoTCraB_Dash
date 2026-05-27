#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

docker compose --profile certbot run --rm certbot renew
./scripts/sync_mqtt_certs.sh
docker exec cuaLot-nginx nginx -s reload
docker compose restart mosquitto
