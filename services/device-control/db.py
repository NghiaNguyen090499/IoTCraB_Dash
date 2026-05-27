"""
@nhom      : cuaLot-system / Device Control Service
@chucnang  : PostgreSQL DB client cho Control Service
             - Lưu audit_log
             - CRUD relay_schedule
             - Query lịch sử điều khiển
@lienquan  : services/device-control/main.py, scripts/init_db.sql
@alias     : database, postgresql, schedule, audit
"""

import json
import os, uuid, logging
import ssl as _ssl
from urllib.parse import quote_plus as _qp
from datetime import datetime
from typing import Optional
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy import text

logger = logging.getLogger(__name__)

DEFAULT_RELAY_CHANNELS = [
    {"id": 1, "name": "Bơm khí", "description": "Cung cấp oxy"},
    {"id": 2, "name": "Máy quạt", "description": "Làm mát"},
    {"id": 3, "name": "Dự phòng 1", "description": "Relay phụ"},
    {"id": 4, "name": "Dự phòng 2", "description": "Relay phụ"},
]

DEFAULT_AUTOMATION_RULES = {
    "water_fill": {
        "enabled": False,
        "channel": 1,
        "start_below": 20.0,
        "stop_at_or_above": 80.0,
    },
    "cooling_fan": {
        "enabled": False,
        "channel": 2,
        "metric": "temp_air",
        "start_above": 35.0,
        "stop_at_or_below": 32.0,
    },
}

DEFAULT_MQTT_CONFIG = {
    "lwt_keepalive_sec": 10,
}

_DB_HOST_RAW = os.getenv('DB_HOST', 'postgres')
_DB_PORT     = os.getenv('DB_PORT', '5432')
_DB_SSL_MODE = os.getenv("DB_SSL_MODE", "verify-full").strip().lower()
_DB_SSL_ROOT_CERT = os.getenv("DB_SSL_ROOT_CERT") or None

def _db_ssl_context():
    """Tạo SSL context cho asyncpg; mặc định verify-full qua hostname."""
    if _DB_SSL_MODE in {"disable", "disabled", "false", "0", "off"}:
        return None

    ctx = _ssl.create_default_context(cafile=_DB_SSL_ROOT_CERT)
    ctx.check_hostname = True
    ctx.verify_mode = _ssl.CERT_REQUIRED
    return ctx

# Encode password tránh ký tự đặc biệt như @
# prepared_statement_cache_size=0 bắt buộc khi dùng Supabase Transaction Pooler
DB_URL = (
    f"postgresql+asyncpg://{_qp(os.getenv('DB_USER','cuaLot_user'))}:"
    f"{_qp(os.getenv('DB_PASS','password'))}@{_DB_HOST_RAW}:"
    f"{_DB_PORT}/{os.getenv('DB_NAME','cuaLot')}"
    f"?prepared_statement_cache_size=0"
)


class ControlDB:
    def __init__(self):
        self._engine  = None
        self._session = None

    async def connect(self):
        self._engine  = create_async_engine(
            DB_URL,
            pool_pre_ping=False,   # Tắt: Supabase quản lý health connection
            connect_args={"statement_cache_size": 0, "ssl": _db_ssl_context()},
        )
        self._session = async_sessionmaker(self._engine, expire_on_commit=False)
        await self.ensure_schema()
        logger.info("[ControlDB] Kết nối PostgreSQL OK")

    async def close(self):
        if self._engine:
            await self._engine.dispose()

    async def ensure_schema(self):
        async with self._session() as s:
            await s.execute(
                text("""
                    ALTER TABLE device_config
                    ADD COLUMN IF NOT EXISTS relay_channels JSONB NOT NULL DEFAULT '[]'::jsonb
                """)
            )
            await s.execute(
                text("""
                    ALTER TABLE device_config
                    ADD COLUMN IF NOT EXISTS automation_rules JSONB NOT NULL DEFAULT '{}'::jsonb
                """)
            )
            await s.execute(
                text("""
                    ALTER TABLE device_config
                    ADD COLUMN IF NOT EXISTS mqtt_config JSONB NOT NULL DEFAULT '{}'::jsonb
                """)
            )
            await s.commit()

    def _normalize_config_row(self, row: Optional[dict], device_id: str) -> dict:
        data = dict(row or {})
        relay_channels = data.get("relay_channels") or DEFAULT_RELAY_CHANNELS
        automation_rules = data.get("automation_rules") or {}
        mqtt_config = data.get("mqtt_config") or {}
        if isinstance(relay_channels, str):
            relay_channels = json.loads(relay_channels)
        if isinstance(automation_rules, str):
            automation_rules = json.loads(automation_rules)
        if isinstance(mqtt_config, str):
            mqtt_config = json.loads(mqtt_config)
        merged_rules = {
            **DEFAULT_AUTOMATION_RULES,
            **automation_rules,
        }
        for key, defaults in DEFAULT_AUTOMATION_RULES.items():
            merged_rules[key] = {
                **defaults,
                **(automation_rules.get(key) or {}),
            }

        return {
            "device_id": device_id,
            "name": data.get("name") or device_id,
            "location": data.get("location") or "",
            "camera_sec": data.get("camera_sec") or 30,
            "sensor_sec": data.get("sensor_sec") or 10,
            "is_active": True if data.get("is_active") is None else data.get("is_active"),
            "relay_channels": relay_channels,
            "automation_rules": merged_rules,
            "mqtt_config": {
                **DEFAULT_MQTT_CONFIG,
                **mqtt_config,
            },
        }

    async def get_device_config(self, device_id: str) -> dict:
        async with self._session() as s:
            rows = await s.execute(
                text("SELECT * FROM device_config WHERE device_id = :did"),
                {"did": device_id},
            )
            row = rows.first()
            if not row:
                return self._normalize_config_row(None, device_id)
            return self._normalize_config_row(dict(row._mapping), device_id)

    async def upsert_device_config(self, device_id: str, body) -> dict:
        relay_channels = json.dumps(
            [channel.model_dump() for channel in body.relay_channels],
            ensure_ascii=False,
        )
        automation_rules = json.dumps(
            body.automation_rules.model_dump(),
            ensure_ascii=False,
        )
        mqtt_config = json.dumps(
            body.mqtt_config.model_dump(),
            ensure_ascii=False,
        )
        async with self._session() as s:
            await s.execute(
                text("""
                    INSERT INTO device_config
                        (device_id, name, location, relay_channels, automation_rules, mqtt_config)
                    VALUES
                        (:did, :name, :location, CAST(:relay_channels AS jsonb), CAST(:automation_rules AS jsonb), CAST(:mqtt_config AS jsonb))
                    ON CONFLICT (device_id) DO UPDATE SET
                        name = EXCLUDED.name,
                        location = EXCLUDED.location,
                        relay_channels = EXCLUDED.relay_channels,
                        automation_rules = EXCLUDED.automation_rules,
                        mqtt_config = EXCLUDED.mqtt_config,
                        updated_at = NOW()
                """),
                {
                    "did": device_id,
                    "name": body.name,
                    "location": body.location,
                    "relay_channels": relay_channels,
                    "automation_rules": automation_rules,
                    "mqtt_config": mqtt_config,
                },
            )
            await s.commit()
        return await self.get_device_config(device_id)

    async def list_device_configs(self) -> list:
        async with self._session() as s:
            rows = await s.execute(
                text("SELECT * FROM device_config ORDER BY device_id")
            )
            return [
                self._normalize_config_row(dict(row._mapping), row._mapping["device_id"])
                for row in rows
            ]

    async def save_audit(self, user_id, action, detail, ip):
        async with self._session() as s:
            await s.execute(
                text("""
                    INSERT INTO audit_log (user_id, action, detail, ip_address)
                    VALUES (CAST(:uid AS uuid), :action, CAST(:detail AS jsonb), CAST(:ip AS inet))
                """),
                {"uid": user_id, "action": action,
                 "detail": json.dumps(detail, ensure_ascii=False, default=str), "ip": ip}
            )
            await s.commit()

    async def list_history(self, device_id, from_time, to_time, limit) -> list:
        filters = ["action LIKE 'relay.%' OR action LIKE 'ir.%'"]
        params  = {"limit": limit}
        if device_id:
            filters.append("detail->>'device_id' = :device_id")
            params["device_id"] = device_id
        if from_time:
            filters.append("created_at >= :from_time")
            params["from_time"] = from_time
        if to_time:
            filters.append("created_at <= :to_time")
            params["to_time"] = to_time
        where = " AND ".join(f"({f})" for f in filters)
        async with self._session() as s:
            rows = await s.execute(
                text(f"""
                    SELECT a.created_at, u.email AS user_email,
                           a.action, a.detail, a.ip_address
                    FROM audit_log a
                    LEFT JOIN users u ON a.user_id = u.id
                    WHERE {where}
                    ORDER BY a.created_at DESC
                    LIMIT :limit
                """),
                params
            )
            return [dict(r._mapping) for r in rows]

    async def list_schedules(self, device_id) -> list:
        async with self._session() as s:
            rows = await s.execute(
                text("SELECT * FROM relay_schedule WHERE device_id = :did ORDER BY channel"),
                {"did": device_id}
            )
            return [dict(r._mapping) for r in rows]

    async def list_all_schedules(self) -> list:
        async with self._session() as s:
            rows = await s.execute(
                text("SELECT * FROM relay_schedule WHERE enabled = true")
            )
            return [dict(r._mapping) for r in rows]

    async def create_schedule(self, device_id, body, user_id) -> str:
        sid = str(uuid.uuid4())
        async with self._session() as s:
            await s.execute(
                text("""
                    INSERT INTO relay_schedule
                        (id, device_id, channel, channel_name, cron_on, cron_off, enabled, created_by)
                    VALUES
                        (:id, :did, :ch, :name, :con, :coff, true, CAST(:uid AS uuid))
                """),
                {
                    "id": sid, "did": device_id,
                    "ch": body.channel, "name": body.channel_name,
                    "con": body.cron_on, "coff": body.cron_off,
                    "uid": user_id,
                }
            )
            await s.commit()
        return sid

    async def delete_schedule(self, schedule_id):
        async with self._session() as s:
            await s.execute(
                text("DELETE FROM relay_schedule WHERE id = :id"),
                {"id": schedule_id}
            )
            await s.commit()
