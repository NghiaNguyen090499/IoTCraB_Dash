"""
@nhom      : cuaLot-system / Vision Service
@chucnang  : Publish MQTT alert khi Vision phát hiện cua lột
@lienquan  : services/vision/main.py, services/vision/mqtt_handler.py
@alias     : alert, mqtt, molting, notification
"""

import json
import logging
from datetime import datetime, timezone

import aiomqtt

from mqtt_config import MQTT_TOPIC_PREFIX, mqtt_client_options

logger = logging.getLogger(__name__)

MOLTING_ALERT_TOPIC_KIND = "vision/molting"


def build_molting_alert_payload(device_id: str, event_id: str, processed: dict) -> dict:
    confidence = float(processed.get("confidence", 0.0) or 0.0)
    return {
        "type": "molting",
        "severity": "critical",
        "device_id": device_id,
        "event_id": event_id,
        "result": processed.get("result"),
        "confidence": confidence,
        "detected_at": _isoformat(processed.get("detected_at")),
        "image_url": processed.get("image_url"),
        "thumbnail_url": processed.get("thumbnail_url"),
        "title": "Cua lột phát hiện",
        "body": f"{device_id}: phát hiện cua lột, độ tin cậy {confidence * 100:.0f}%",
        "url": "/vision",
    }


async def publish_molting_alert(device_id: str, event_id: str, processed: dict) -> bool:
    """Mở kết nối MQTT ngắn hạn để publish alert, dùng cho HTTP upload path."""
    async with aiomqtt.Client(**mqtt_client_options()) as client:
        return await publish_molting_alert_with_client(client, device_id, event_id, processed)


async def publish_molting_alert_with_client(client, device_id: str, event_id: str, processed: dict) -> bool:
    topic = f"{MQTT_TOPIC_PREFIX}/alerts/{device_id}/{MOLTING_ALERT_TOPIC_KIND}"
    payload = build_molting_alert_payload(device_id, event_id, processed)
    await client.publish(topic, json.dumps(payload, ensure_ascii=False), qos=1)
    logger.warning("[Vision] Published molting alert → %s event=%s", topic, event_id)
    return True


def should_alert_molting(processed: dict, min_confidence: float = 0.6) -> bool:
    return (
        processed.get("result") == "molting"
        and float(processed.get("confidence", 0.0) or 0.0) >= min_confidence
    )


def _isoformat(value) -> str:
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.isoformat()
    return str(value) if value else datetime.now(timezone.utc).isoformat()
