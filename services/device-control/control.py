"""
@nhom      : cuaLot-system / Device Control Service
@chucnang  : MQTT publisher cho relay và IR LED
             - Publish JSON lệnh điều khiển đến ESP32-CAM
             - Auto-off sau duration_sec giây
             - Track connection state
@input     : device_id (str), channel (int), state (str)
@output    : command_id (str) — UUID của lệnh
@lienquan  : services/device-control/main.py
@alias     : mqtt, control, relay, publish
"""

import asyncio
import contextlib
import json
import uuid
import logging
import os
import aiomqtt
from datetime import datetime, timezone
from mqtt_config import MQTT_HOST, MQTT_PORT, MQTT_TLS, MQTT_TOPIC_PREFIX, mqtt_client_options

logger = logging.getLogger(__name__)

TOPIC_PREFIX = MQTT_TOPIC_PREFIX


class MQTTController:
    def __init__(self):
        self._client      = None
        self.is_connected = False
        self._lock        = asyncio.Lock()
        self._ack_task    = None
        self._pending_acks = {}

    async def connect(self):
        """Kết nối MQTT broker"""
        async with self._lock:
            try:
                await self._connect_locked()
            except Exception:
                pass

    async def _connect_locked(self):
        """Kết nối MQTT broker. Caller phải giữ self._lock."""
        try:
            await self._close_client_locked()
            self._client = aiomqtt.Client(**mqtt_client_options())
            await self._client.__aenter__()
            self.is_connected = True
            if self._ack_task is None or self._ack_task.done():
                self._ack_task = asyncio.create_task(self._listen_acks())
            transport = "TLS" if MQTT_TLS else "TCP"
            logger.info(f"[Control MQTT] Kết nối {MQTT_HOST}:{MQTT_PORT} ({transport}) OK")
        except Exception as e:
            logger.error(f"[Control MQTT] Lỗi kết nối: {e}")
            self.is_connected = False
            self._client = None
            raise

    async def disconnect(self):
        if self._ack_task:
            self._ack_task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self._ack_task
        async with self._lock:
            await self._close_client_locked()

    async def _close_client_locked(self):
        """Đóng MQTT client hiện tại. Caller phải giữ self._lock."""
        if self._client:
            with contextlib.suppress(Exception):
                await self._client.__aexit__(None, None, None)
        self._client = None
        self.is_connected = False

    async def _ensure_connected_locked(self):
        """Reconnect nếu client publish đã mất kết nối."""
        if self.is_connected and self._client is not None:
            return
        await self._connect_locked()

    async def _publish_locked(self, topic: str, payload: dict, retain: bool):
        if self._client is None:
            raise RuntimeError("MQTT chưa kết nối")
        await self._client.publish(
            topic,
            json.dumps(payload),
            qos=1,
            retain=retain,
        )

    async def _publish(self, topic: str, payload: dict, retain: bool = False, track_ack: bool = False) -> str:
        """Publish JSON payload, trả về command_id"""
        command_id = str(uuid.uuid4())
        payload["command_id"] = command_id
        if track_ack:
            self._pending_acks[command_id] = asyncio.get_running_loop().create_future()

        try:
            async with self._lock:
                await self._ensure_connected_locked()
                try:
                    await self._publish_locked(topic, payload, retain)
                except aiomqtt.MqttError as e:
                    logger.warning("[Control MQTT] Publish lỗi: %s — reconnect và thử lại", e)
                    await self._close_client_locked()
                    await self._connect_locked()
                    await self._publish_locked(topic, payload, retain)
        except Exception:
            if track_ack:
                self._pending_acks.pop(command_id, None)
            self.is_connected = False
            raise
        logger.info(f"[Control] Publish → {topic}: {payload}")
        return command_id

    async def send_relay(self, device_id: str, channel: int, state: str, track_ack: bool = False) -> str:
        """
        Gửi lệnh bật/tắt relay
        @input  channel (int) — 1-4
        @input  state (str)   — 'on' | 'off'
        """
        topic = f"{TOPIC_PREFIX}/{device_id}/control/relay"
        return await self._publish(topic, {"channel": channel, "state": state}, track_ack=track_ack)

    async def send_ir(self, device_id: str, brightness: int) -> str:
        """Điều chỉnh độ sáng IR LED (0-100)"""
        topic = f"{TOPIC_PREFIX}/{device_id}/control/ir"
        return await self._publish(topic, {"brightness": brightness})

    async def send_camera(self, device_id: str, payload: dict) -> str:
        """Điều khiển chế độ chụp và thông số camera"""
        topic = f"{TOPIC_PREFIX}/{device_id}/control/camera"
        clean_payload = {k: v for k, v in payload.items() if v is not None}
        return await self._publish(topic, clean_payload)

    async def send_interval(self, device_id: str, camera_sec: int, sensor_sec: int) -> str:
        """Cập nhật chu kỳ capture"""
        topic = f"{TOPIC_PREFIX}/{device_id}/control/interval"
        return await self._publish(topic, {"camera_sec": camera_sec, "sensor_sec": sensor_sec})

    async def send_device_config(self, device_id: str, payload: dict) -> str:
        """Gửi cấu hình runtime xuống ESP32. Retain để thiết bị offline nhận khi online lại."""
        topic = f"{TOPIC_PREFIX}/{device_id}/control/config"
        return await self._publish(topic, payload, retain=True)

    async def publish_automation_status(self, device_id: str, payload: dict):
        """Publish trạng thái rule tự động để Dashboard hiển thị realtime."""
        rule_name = payload.get("rule_name", "status")
        topic = f"{TOPIC_PREFIX}/alerts/{device_id}/automation/{rule_name}"
        event_payload = {
            "device_id": device_id,
            "ts": datetime.now(timezone.utc).isoformat(),
            **payload,
        }

        async with self._lock:
            if not self.is_connected:
                raise RuntimeError("MQTT chưa kết nối")
            await self._client.publish(
                topic,
                json.dumps(event_payload),
                qos=1,
                retain=True,
            )
        logger.info(f"[Control] Automation status → {topic}: {event_payload}")

    async def wait_for_ack(self, command_id: str, timeout_sec: float | None = None) -> dict | None:
        """Chờ ESP32 publish ACK cho command_id; trả None khi timeout."""
        timeout = timeout_sec or float(os.getenv("COMMAND_ACK_TIMEOUT_SEC", "5"))
        future = self._pending_acks.get(command_id)
        if future is None:
            return None

        try:
            return await asyncio.wait_for(future, timeout=timeout)
        except asyncio.TimeoutError:
            return None
        finally:
            self._pending_acks.pop(command_id, None)

    async def _listen_acks(self):
        reconnect_delay = 5
        while True:
            try:
                async with aiomqtt.Client(**mqtt_client_options()) as client:
                    async with client.messages() as messages:
                        await client.subscribe(f"{TOPIC_PREFIX}/+/ack/+", qos=1)
                        logger.info("[Control MQTT] Subscribed ACK topics")
                        async for message in messages:
                            topic = str(message.topic)
                            payload = message.payload.decode("utf-8", errors="ignore")
                            command_id = topic.rsplit("/", 1)[-1]
                            try:
                                data = json.loads(payload)
                            except json.JSONDecodeError:
                                data = {"command_id": command_id, "ok": False, "raw": payload}
                            command_id = str(data.get("command_id") or command_id)
                            future = self._pending_acks.get(command_id)
                            if future and not future.done():
                                future.set_result(data)
            except asyncio.CancelledError:
                raise
            except Exception as e:
                logger.warning("[Control MQTT] ACK listener lỗi: %s — thử lại sau %ss", e, reconnect_delay)
                await asyncio.sleep(reconnect_delay)

    async def auto_off(self, device_id: str, channel: int, delay_sec: int):
        """Tự động tắt relay sau delay_sec giây"""
        logger.info(f"[Control] Auto-off relay {channel} sau {delay_sec}s — device: {device_id}")
        await asyncio.sleep(delay_sec)
        try:
            await self.send_relay(device_id, channel, "off")
            logger.info(f"[Control] Auto-off executed — {device_id} relay {channel}")
        except Exception as e:
            logger.error(f"[Control] Auto-off lỗi: {e}")
