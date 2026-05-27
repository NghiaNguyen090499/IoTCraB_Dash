"""
@nhom      : cuaLot-system / Vision Service
@chucnang  : MQTT listener cho Vision Service
             Subscribe cuaLot/+/camera/image (binary JPEG)
             Gọi detector → storage → db → alert nếu molting
@lienquan  : services/vision/detector.py, services/vision/storage.py, services/vision/db.py
@alias     : mqtt, vision, camera, subscribe
"""

import asyncio
import logging
from datetime import datetime
import aiomqtt
from alert_publisher import publish_molting_alert_with_client, should_alert_molting
from mqtt_config import MQTT_HOST, MQTT_PORT, MQTT_TLS, MQTT_TOPIC_PREFIX, mqtt_client_options

logger = logging.getLogger(__name__)

TOPIC_PREFIX = MQTT_TOPIC_PREFIX


def _extract_device_id(topic: str) -> str:
    parts = topic.split("/")
    return parts[1] if len(parts) >= 2 else "unknown"


async def start_vision_mqtt(detector, storage, db):
    """
    Async MQTT listener — nhận ảnh binary JPEG từ ESP32-CAM
    Chạy vô hạn với auto-reconnect
    """
    reconnect_delay = 5

    while True:
        try:
            transport = "TLS" if MQTT_TLS else "TCP"
            logger.info(f"[Vision MQTT] Kết nối {MQTT_HOST}:{MQTT_PORT} ({transport})...")
            async with aiomqtt.Client(**mqtt_client_options()) as client:
                async with client.messages() as messages:
                    # Subscribe camera image topics (binary payload)
                    await client.subscribe(f"{TOPIC_PREFIX}/+/camera/image", qos=0)
                    logger.info("[Vision MQTT] Subscribed camera/image topics")

                    loop = asyncio.get_running_loop()
                    async for message in messages:
                        topic      = str(message.topic)
                        jpeg_bytes = bytes(message.payload)
                        device_id  = _extract_device_id(topic)

                        if not jpeg_bytes:
                            continue

                        # Xử lý decode/inference/upload trong thread pool; ghi DB ở event loop chính.
                        processed = await loop.run_in_executor(
                            None,
                            _process_image,
                            device_id, jpeg_bytes, detector, storage
                        )
                        if processed is None:
                            continue

                        event_id = await db.save_event(
                            device_id=device_id,
                            image_url=processed["image_url"],
                            thumbnail_url=processed["thumbnail_url"],
                            result=processed["result"],
                            confidence=processed["confidence"],
                            bbox=processed["bbox"],
                            detected_at=processed["detected_at"],
                        )

                        if should_alert_molting(processed):
                            logger.warning(
                                f"[Vision] CUA LOT phát hiện tại {device_id}! "
                                f"conf={processed['confidence']:.2f}, event={event_id}"
                            )
                            try:
                                await publish_molting_alert_with_client(client, device_id, event_id, processed)
                            except Exception as e:
                                logger.error("[Vision] Không publish được molting alert: %s", e)

        except aiomqtt.MqttError as e:
            logger.warning(f"[Vision MQTT] Lỗi: {e} — thử lại sau {reconnect_delay}s")
            await asyncio.sleep(reconnect_delay)
        except Exception as e:
            logger.error(f"[Vision MQTT] Lỗi không xác định: {e}")
            await asyncio.sleep(reconnect_delay)


def _process_image(device_id, jpeg_bytes, detector, storage):
    """
    Xử lý ảnh đồng bộ (chạy trong thread pool):
    1. YOLOv8 inference
    2. Upload lên MinIO
    3. Trả metadata để coroutine chính lưu PostgreSQL
    """
    logger.info(f"[Vision] Xử lý ảnh từ {device_id} ({len(jpeg_bytes)} bytes)")

    # Bước 1: Inference
    detection = detector.detect(jpeg_bytes)
    result     = detection.get("result", "uncertain")
    confidence = detection.get("confidence", 0.0)
    bbox       = detection.get("bbox")

    # Bước 2: Upload ảnh lên MinIO
    try:
        urls = storage.upload_image(device_id, jpeg_bytes)
    except Exception as e:
        logger.error(f"[Vision] MinIO upload lỗi: {e}")
        return

    return {
        "image_url": urls["image_url"],
        "thumbnail_url": urls["thumbnail_url"],
        "result": result,
        "confidence": confidence,
        "bbox": bbox,
        "detected_at": datetime.utcnow(),
    }
