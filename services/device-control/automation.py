"""
@nhom      : cuaLot-system / Device Control Service
@chucnang  : Automation engine — subscribe sensor MQTT và điều khiển relay theo rule
@lienquan  : services/device-control/main.py, services/device-control/control.py
@alias     : automation, relay, mqtt, sensor, threshold
"""

import asyncio
import json
import logging
import time

import aiomqtt
from mqtt_config import MQTT_HOST, MQTT_PORT, MQTT_TLS, MQTT_TOPIC_PREFIX, mqtt_client_options

logger = logging.getLogger(__name__)

TOPIC_PREFIX = MQTT_TOPIC_PREFIX


class AutomationEngine:
    def __init__(self, controller, db):
        self._controller = controller
        self._db = db
        self._task = None
        self._config_cache = {}
        self._last_states = {}

    async def start(self):
        if self._task and not self._task.done():
            return
        self._task = asyncio.create_task(self._run())
        logger.info("[Automation] Started")

    def stop(self):
        if self._task:
            self._task.cancel()

    def invalidate(self, device_id: str):
        self._config_cache.pop(device_id, None)
        for key in list(self._last_states):
            if key[0] == device_id:
                self._last_states.pop(key, None)

    async def handle_manual_relay_override(
        self,
        device_id: str,
        channel: int,
        state: str,
        command_id: str,
    ):
        """Đồng bộ trạng thái automation khi relay được bật/tắt bằng tay."""
        desired = state == "on"
        try:
            config = await self._get_config(device_id)
            rules = config.get("automation_rules") or {}

            for rule_name in ("water_fill", "cooling_fan"):
                rule = rules.get(rule_name) or {}
                rule_channel = int(rule.get("channel", 0) or 0)
                if rule_channel != channel:
                    continue

                if desired and not rule.get("enabled"):
                    continue

                self._last_states[(device_id, rule_name)] = desired
                await self._controller.publish_automation_status(
                    device_id,
                    {
                        "rule_name": rule_name,
                        "channel": channel,
                        "state": state,
                        "active": desired,
                        "source": "manual",
                        "command_id": command_id,
                    },
                )
        except Exception as e:
            logger.warning("[Automation] Không đồng bộ được manual override: %s", e)

    async def _run(self):
        reconnect_delay = 5

        while True:
            try:
                transport = "TLS" if MQTT_TLS else "TCP"
                logger.info(f"[Automation] Kết nối MQTT {MQTT_HOST}:{MQTT_PORT} ({transport})...")
                async with aiomqtt.Client(**mqtt_client_options()) as client:
                    async with client.messages() as messages:
                        await client.subscribe(f"{TOPIC_PREFIX}/+/sensor/#", qos=1)
                        logger.info("[Automation] Subscribed sensor topics")

                        async for message in messages:
                            topic = str(message.topic)
                            payload = message.payload.decode("utf-8", errors="ignore")
                            await self._handle_message(topic, payload)

            except asyncio.CancelledError:
                raise
            except aiomqtt.MqttError as e:
                logger.warning(f"[Automation] MQTT lỗi: {e} — thử lại sau {reconnect_delay}s")
                await asyncio.sleep(reconnect_delay)
            except Exception as e:
                logger.error(f"[Automation] Lỗi không xác định: {e}")
                await asyncio.sleep(reconnect_delay)

    async def _get_config(self, device_id: str) -> dict:
        cached = self._config_cache.get(device_id)
        now = time.monotonic()
        if cached and now - cached["ts"] < 10:
            return cached["config"]

        config = await self._db.get_device_config(device_id)
        self._config_cache[device_id] = {"ts": now, "config": config}
        return config

    async def _handle_message(self, topic: str, payload: str):
        try:
            data = json.loads(payload)
        except json.JSONDecodeError:
            return

        device_id = self._extract_device_id(topic)
        config = await self._get_config(device_id)
        rules = config.get("automation_rules") or {}

        if "/sensor/water_level" in topic:
            await self._handle_water_level(device_id, rules.get("water_fill") or {}, data)
            return

        if "/sensor/dht11" in topic or "/sensor/water" in topic:
            await self._handle_temperature(device_id, rules.get("cooling_fan") or {}, data)

    async def _handle_water_level(self, device_id: str, rule: dict, data: dict):
        if not rule.get("enabled"):
            return
        value = data.get("water_level_percent")
        if value is None:
            return

        value = float(value)
        channel = int(rule.get("channel", 1))
        start_below = float(rule.get("start_below", 20))
        stop_at_or_above = float(rule.get("stop_at_or_above", 80))

        desired = None
        if value <= start_below:
            desired = True
        elif value >= stop_at_or_above:
            desired = False

        if desired is not None:
            await self._publish_if_changed(device_id, "water_fill", channel, desired, value)

    async def _handle_temperature(self, device_id: str, rule: dict, data: dict):
        if not rule.get("enabled"):
            return

        metric = rule.get("metric", "temp_air")
        value = data.get(metric)
        if value is None:
            return

        value = float(value)
        channel = int(rule.get("channel", 2))
        start_above = float(rule.get("start_above", 35))
        stop_at_or_below = float(rule.get("stop_at_or_below", 32))

        desired = None
        if value >= start_above:
            desired = True
        elif value <= stop_at_or_below:
            desired = False

        if desired is not None:
            await self._publish_if_changed(device_id, "cooling_fan", channel, desired, value)

    async def _publish_if_changed(self, device_id: str, rule_name: str, channel: int, desired: bool, value: float):
        key = (device_id, rule_name)
        if self._last_states.get(key) == desired:
            return

        state = "on" if desired else "off"
        command_id = await self._controller.send_relay(device_id, channel, state)
        try:
            await self._controller.publish_automation_status(
                device_id,
                {
                    "rule_name": rule_name,
                    "channel": channel,
                    "state": state,
                    "active": desired,
                    "sensor_value": value,
                    "command_id": command_id,
                },
            )
        except Exception as e:
            logger.warning("[Automation] Không publish được automation status: %s", e)
        self._last_states[key] = desired
        logger.info(
            "[Automation] %s %s relay%d=%s value=%.2f command=%s",
            device_id,
            rule_name,
            channel,
            state,
            value,
            command_id,
        )

    def _extract_device_id(self, topic: str) -> str:
        parts = topic.split("/")
        return parts[1] if len(parts) >= 2 else "unknown"
