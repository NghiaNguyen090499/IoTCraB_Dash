"""
@nhom      : cuaLot-system / Sensor Service
@chucnang  : MQTT async listener — subscribe sensor topics, validate, lưu InfluxDB
             - Dùng aiomqtt (async wrapper cho paho-mqtt)
             - Subscribe: cuaLot/+/sensor/# và cuaLot/+/status
             - Validate range: temp_water 10-45°C, humidity 0-100%
             - Kiểm tra ngưỡng alert
@input     : influx (InfluxClient) — instance để ghi dữ liệu
@lienquan  : services/sensor/main.py, services/sensor/influx.py
@alias     : mqtt, subscriber, sensor, validation
"""

import os
import json
import asyncio
import logging
import time
import aiomqtt
from push_service import build_alert_payload, send_alert_to_roles
from mqtt_config import MQTT_HOST, MQTT_PORT, MQTT_TLS, MQTT_TOPIC_PREFIX, mqtt_client_options

logger = logging.getLogger(__name__)

TOPIC_PREFIX = MQTT_TOPIC_PREFIX

# Range validation (°C, %)
TEMP_WATER_MIN  = 10.0
TEMP_WATER_MAX  = 45.0
TEMP_AIR_MIN    = -10.0
TEMP_AIR_MAX    = 60.0
HUMIDITY_MIN    = 0.0
HUMIDITY_MAX    = 100.0

# Ngưỡng cảnh báo gửi ra điện thoại
ALERT_TEMP_WATER_MIN = float(os.getenv("ALERT_TEMP_WATER_MIN", "15"))
ALERT_TEMP_WATER_MAX = float(os.getenv("ALERT_TEMP_WATER_MAX", "40"))
ALERT_WATER_LEVEL_MIN = float(os.getenv("ALERT_WATER_LEVEL_MIN", "20"))
ALERT_COOLDOWN_SEC = int(os.getenv("ALERT_COOLDOWN_SEC", "60"))
ALERT_PUSH_ROLES = [
    role.strip()
    for role in os.getenv("ALERT_PUSH_ROLES", "admin,technician,viewer").split(",")
    if role.strip()
]
_last_alert_sent_at: dict[str, float] = {}


def _validate_dht11(data: dict) -> bool:
    """Kiểm tra dữ liệu DHT11 trong range hợp lệ"""
    temp  = data.get("temp_air")
    humid = data.get("humidity")
    if temp is None or humid is None:
        return False
    return (TEMP_AIR_MIN <= float(temp) <= TEMP_AIR_MAX and
            HUMIDITY_MIN  <= float(humid) <= HUMIDITY_MAX)


def _validate_water(data: dict) -> bool:
    """Kiểm tra nhiệt độ nước trong range hợp lệ"""
    temp = data.get("temp_water")
    if temp is None:
        return False
    return TEMP_WATER_MIN <= float(temp) <= TEMP_WATER_MAX


def _validate_water_level(data: dict) -> bool:
    """Kiểm tra dữ liệu mực nước trong range hợp lệ"""
    percent = data.get("water_level_percent")
    raw = data.get("water_level_raw")
    if percent is None or raw is None:
        return False
    return 0.0 <= float(percent) <= 100.0 and 0.0 <= float(raw) <= 4095.0


def _extract_device_id(topic: str) -> str:
    """Lấy device_id từ topic: cuaLot/{device_id}/sensor/..."""
    parts = topic.split("/")
    return parts[1] if len(parts) >= 2 else "unknown"


async def start_mqtt_listener(influx):
    """
    Async MQTT listener — chạy vô hạn với auto-reconnect
    Được gọi trong FastAPI startup event
    """
    reconnect_delay = 5  # giây

    while True:
        try:
            transport = "TLS" if MQTT_TLS else "TCP"
            logger.info(f"[MQTT] Đang kết nối {MQTT_HOST}:{MQTT_PORT} ({transport})...")
            async with aiomqtt.Client(**mqtt_client_options()) as client:
                async with client.messages() as messages:
                    # Subscribe sensor + device status sau khi queue nhận message sẵn sàng
                    await client.subscribe(f"{TOPIC_PREFIX}/+/sensor/#", qos=1)
                    await client.subscribe(f"{TOPIC_PREFIX}/+/status", qos=1)
                    await client.subscribe(f"{TOPIC_PREFIX}/alerts/+/vision/+", qos=1)
                    logger.info("[MQTT] Connected & subscribed sensor/status/vision-alert topics")

                    async for message in messages:
                        topic   = str(message.topic)
                        payload = message.payload.decode("utf-8", errors="ignore")

                        await _handle_message(topic, payload, influx, is_retained=message.retain)

        except aiomqtt.MqttError as e:
            logger.warning(f"[MQTT] Lỗi kết nối: {e} — thử lại sau {reconnect_delay}s")
            await asyncio.sleep(reconnect_delay)
        except Exception as e:
            logger.error(f"[MQTT] Lỗi không xác định: {e}")
            await asyncio.sleep(reconnect_delay)


async def _handle_message(topic: str, payload: str, influx, is_retained: bool = False):
    """Xử lý message nhận được từ MQTT"""
    try:
        data = json.loads(payload)
    except json.JSONDecodeError:
        logger.warning(f"[MQTT] JSON parse lỗi — topic: {topic}, payload: {payload[:100]}")
        return

    if _is_vision_alert_topic(topic):
        await _handle_vision_alert(topic, data)
        return

    # Phân loại theo topic
    device_id = _extract_device_id(topic)
    if topic.endswith("/status"):
        await _handle_status(device_id, data)
    elif is_retained and "/sensor/" in topic:
        logger.debug(f"[MQTT] Bỏ qua retained sensor snapshot — topic: {topic}")
        return

    elif "/sensor/dht11" in topic:
        if not _validate_dht11(data):
            logger.warning(f"[MQTT] DHT11 validation fail — device: {device_id}, data: {data}")
            return

        await influx.write_dht11(
            device_id=device_id,
            temp_air=float(data["temp_air"]),
            humidity=float(data["humidity"]),
        )
        logger.debug(f"[Sensor] DHT11 OK — {device_id}: {data['temp_air']}°C, {data['humidity']}%")

    elif "/sensor/water_level" in topic:
        if not _validate_water_level(data):
            logger.warning(f"[MQTT] Water level validation fail — device: {device_id}, data: {data}")
            return

        await influx.write_water_level(
            device_id=device_id,
            raw=float(data["water_level_raw"]),
            percent=float(data["water_level_percent"]),
        )
        logger.debug(f"[Sensor] Water level OK — {device_id}: {data['water_level_percent']}%")
        await _check_alert(device_id, "water_level", float(data["water_level_percent"]))

    elif "/sensor/water" in topic:
        if not _validate_water(data):
            logger.warning(f"[MQTT] Water temp validation fail — device: {device_id}, data: {data}")
            return

        await influx.write_water_temp(
            device_id=device_id,
            temp_water=float(data["temp_water"]),
        )
        logger.debug(f"[Sensor] Water OK — {device_id}: {data['temp_water']}°C")

        # Kiểm tra ngưỡng alert
        await _check_alert(device_id, "temp_water", float(data["temp_water"]))


async def _handle_status(device_id: str, data: dict):
    """Xử lý heartbeat/LWT của thiết bị."""
    online = data.get("online")
    if online is None:
        status = str(data.get("status", "")).lower()
        if status not in {"online", "offline"}:
            return
        online = status == "online"
    elif isinstance(online, str):
        value = online.lower()
        if value not in {"true", "false"}:
            return
        online = value == "true"

    if online is False:
        reason = data.get("reason") or "connection_lost"
        logger.warning(f"[Device] OFFLINE — {device_id}, reason={reason}")
        await _send_alert_if_allowed(
            device_id=device_id,
            alert_type="device_offline",
            title="Thiết bị mất kết nối",
            message=f"{device_id}: mất kết nối MQTT/WiFi ({reason}). Kiểm tra nguồn, WiFi hoặc broker.",
        )
        return

    if online is True:
        rssi = data.get("wifi_rssi")
        suffix = f", RSSI={rssi} dBm" if rssi is not None else ""
        logger.info(f"[Device] ONLINE — {device_id}{suffix}")


async def _handle_vision_alert(topic: str, data: dict):
    """Nhận alert từ Vision Service và gửi Web Push."""
    parts = topic.split("/")
    alert_type = data.get("type") or (parts[4] if len(parts) >= 5 else "")
    if alert_type != "molting":
        return

    device_id = data.get("device_id") or _extract_alert_device_id(topic)
    confidence = data.get("confidence")
    try:
        confidence_text = f", độ tin cậy {float(confidence) * 100:.0f}%" if confidence is not None else ""
    except (TypeError, ValueError):
        confidence_text = ""

    event_id = data.get("event_id")
    event_text = f" (event {event_id})" if event_id else ""
    await _send_alert_if_allowed(
        device_id=device_id,
        alert_type="molting",
        title=data.get("title") or "Cua lột phát hiện",
        message=data.get("body") or f"{device_id}: phát hiện cua lột{confidence_text}{event_text}",
        severity=data.get("severity") or "critical",
        url=data.get("url") or "/vision",
    )


async def _check_alert(device_id: str, metric: str, value: float):
    """
    Kiểm tra ngưỡng và gửi alert nếu cần
    """
    if metric == "temp_water":
        if value < ALERT_TEMP_WATER_MIN:
            await _send_alert_if_allowed(
                device_id=device_id,
                alert_type="temp_low",
                title="Nhiệt độ nước thấp",
                message=f"{device_id}: nhiệt độ nước {value:.1f}°C, dưới ngưỡng {ALERT_TEMP_WATER_MIN:.1f}°C",
            )
        elif value > ALERT_TEMP_WATER_MAX:
            await _send_alert_if_allowed(
                device_id=device_id,
                alert_type="temp_high",
                title="Nhiệt độ nước cao",
                message=f"{device_id}: nhiệt độ nước {value:.1f}°C, vượt ngưỡng {ALERT_TEMP_WATER_MAX:.1f}°C",
            )

    elif metric == "water_level" and value <= ALERT_WATER_LEVEL_MIN:
        await _send_alert_if_allowed(
            device_id=device_id,
            alert_type="water_low",
            title="Mực nước thấp",
            message=f"{device_id}: mực nước {value:.0f}%, dưới ngưỡng {ALERT_WATER_LEVEL_MIN:.0f}%",
        )


async def _send_alert_if_allowed(
    device_id: str,
    alert_type: str,
    title: str,
    message: str,
    severity: str = "warning",
    url: str = "/alerts",
):
    """Gửi Web Push có cooldown để tránh spam khi sensor publish liên tục."""
    alert_key = f"{device_id}:{alert_type}"
    now = time.monotonic()
    last_sent = _last_alert_sent_at.get(alert_key, 0)
    if now - last_sent < ALERT_COOLDOWN_SEC:
        return

    _last_alert_sent_at[alert_key] = now
    logger.warning(f"[ALERT] {message}")

    payload = build_alert_payload(
        alert_type=alert_type,
        device_id=device_id,
        title=title,
        body=message,
        severity=severity,
        url=url,
    )
    summary = await send_alert_to_roles(payload, ALERT_PUSH_ROLES)
    logger.info(
        "[WebPush] alert=%s attempted=%s sent=%s failed=%s disabled=%s configured=%s",
        alert_key,
        summary.attempted,
        summary.sent,
        summary.failed,
        summary.disabled,
        summary.configured,
    )


def _is_vision_alert_topic(topic: str) -> bool:
    return topic.startswith(f"{TOPIC_PREFIX}/alerts/") and "/vision/" in topic


def _extract_alert_device_id(topic: str) -> str:
    parts = topic.split("/")
    return parts[2] if len(parts) >= 3 else "unknown"
