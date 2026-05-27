"""
@nhom      : cuaLot-system / Vision Service
@chucnang  : PostgreSQL async DB client cho Vision Service
             - Lưu detection_events
             - Query events theo filter
             - Confirm/deny event
             - Stats theo ngày
@lienquan  : services/vision/main.py, scripts/init_db.sql
@alias     : database, postgresql, detection, events
"""

import os
import uuid
import json
import logging
import ssl as _ssl
from urllib.parse import quote_plus as _qp
from datetime import datetime
from typing import Optional
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy import text

logger = logging.getLogger(__name__)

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


class VisionDB:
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
        logger.info("[VisionDB] Kết nối PostgreSQL OK")

    async def close(self):
        if self._engine:
            await self._engine.dispose()

    async def save_event(
        self, device_id, image_url, thumbnail_url,
        result, confidence, bbox, detected_at
    ):
        """Lưu sự kiện phát hiện vào detection_events"""
        async with self._session() as session:
            event_id = str(uuid.uuid4())
            await session.execute(
                text("""
                    INSERT INTO detection_events
                        (id, device_id, image_url, thumbnail_url,
                         detected_at, result, confidence, bbox)
                    VALUES
                        (:id, :device_id, :image_url, :thumbnail_url,
                         :detected_at, :result, :confidence, CAST(:bbox AS jsonb))
                """),
                {
                    "id":            event_id,
                    "device_id":     device_id,
                    "image_url":     image_url,
                    "thumbnail_url": thumbnail_url,
                    "detected_at":   detected_at,
                    "result":        result,
                    "confidence":    confidence,
                    "bbox":          json.dumps(bbox) if bbox else "null",
                }
            )
            await session.commit()
            return event_id

    def _normalize_event(self, row: dict) -> dict:
        if row.get("id") is not None:
            row["id"] = str(row["id"])
        if row.get("confirmed_by") is not None:
            row["confirmed_by"] = str(row["confirmed_by"])
        return row

    async def list_events(
        self, device_id=None, from_time=None,
        to_time=None, result=None, limit=50
    ) -> list:
        """Danh sách events với filter"""
        filters = ["1=1"]
        params  = {"limit": limit}

        if device_id:
            filters.append("device_id = :device_id")
            params["device_id"] = device_id
        if result:
            filters.append("result = :result")
            params["result"] = result
        if from_time:
            filters.append("detected_at >= :from_time")
            params["from_time"] = from_time
        if to_time:
            filters.append("detected_at <= :to_time")
            params["to_time"] = to_time

        where = " AND ".join(f"({f})" for f in filters)
        async with self._session() as session:
            rows = await session.execute(
                text(f"""
                    SELECT id, device_id, image_url, thumbnail_url,
                           detected_at, result, confidence, bbox,
                           is_confirmed, confirmed_at
                    FROM detection_events
                    WHERE {where}
                    ORDER BY detected_at DESC
                    LIMIT :limit
                """),
                params
            )
            return [self._normalize_event(dict(r._mapping)) for r in rows]

    async def get_event(self, event_id: str) -> Optional[dict]:
        async with self._session() as session:
            row = await session.execute(
                text("SELECT * FROM detection_events WHERE id = :id"),
                {"id": event_id}
            )
            r = row.fetchone()
            return self._normalize_event(dict(r._mapping)) if r else None

    async def confirm_event(self, event_id: str, confirmed: bool, user_id: str):
        async with self._session() as session:
            await session.execute(
                text("""
                    UPDATE detection_events
                    SET is_confirmed = :confirmed,
                        confirmed_by = CAST(:user_id AS uuid),
                        confirmed_at = NOW()
                    WHERE id = :event_id
                """),
                {"confirmed": confirmed, "user_id": user_id, "event_id": event_id}
            )
            await session.commit()

    async def delete_event(self, event_id: str) -> bool:
        """Xóa metadata detection event khỏi PostgreSQL."""
        async with self._session() as session:
            result = await session.execute(
                text("DELETE FROM detection_events WHERE id = :event_id"),
                {"event_id": event_id}
            )
            await session.commit()
            return result.rowcount > 0

    async def get_stats(self, device_id=None, date=None) -> dict:
        filters = ["1=1"]
        params  = {}
        if device_id:
            filters.append("device_id = :device_id")
            params["device_id"] = device_id
        if date:
            filters.append("DATE(detected_at) = :date")
            params["date"] = date

        where = " AND ".join(f"({f})" for f in filters)
        async with self._session() as session:
            row = await session.execute(
                text(f"""
                    SELECT
                        COUNT(*)                            AS total_detections,
                        COUNT(*) FILTER(WHERE result='molting')  AS molting_count,
                        COUNT(*) FILTER(WHERE result='normal')   AS normal_count,
                        COUNT(*) FILTER(WHERE result='uncertain') AS uncertain_count
                    FROM detection_events WHERE {where}
                """),
                params
            )
            r = row.fetchone()
            return dict(r._mapping) if r else {}
