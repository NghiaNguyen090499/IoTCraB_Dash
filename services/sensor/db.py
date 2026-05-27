"""
@nhom      : cuaLot-system / Sensor Service
@chucnang  : PostgreSQL DB client cho Sensor Service
             Lưu và đọc ngưỡng cảnh báo (alert_config)
@lienquan  : services/sensor/main.py, scripts/init_db.sql
@alias     : database, postgresql, threshold, alert
"""

import os, logging
import ssl as _ssl
from urllib.parse import quote_plus as _qp
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy import bindparam, text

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

_engine  = None
_session = None

async def _get_session():
    global _engine, _session
    if _engine is None:
        _engine  = create_async_engine(
            DB_URL,
            pool_pre_ping=False,   # Tắt: Supabase quản lý health connection
            connect_args={"statement_cache_size": 0, "ssl": _db_ssl_context()},
        )
        _session = async_sessionmaker(_engine, expire_on_commit=False)
    return _session

async def save_threshold(body):
    """Lưu ngưỡng cảnh báo vào bảng alert_config"""
    session_factory = await _get_session()
    async with session_factory() as s:
        await s.execute(
            text("""
                INSERT INTO alert_config
                    (device_id, min_temp_water, max_temp_water, min_humidity, max_humidity, alert_email)
                VALUES
                    (:did, :min_tw, :max_tw, :min_hum, :max_hum, :email)
                ON CONFLICT (device_id) DO UPDATE SET
                    min_temp_water = EXCLUDED.min_temp_water,
                    max_temp_water = EXCLUDED.max_temp_water,
                    min_humidity   = EXCLUDED.min_humidity,
                    max_humidity   = EXCLUDED.max_humidity,
                    alert_email    = EXCLUDED.alert_email,
                    updated_at     = NOW()
            """),
            {
                "did":     body.device_id,
                "min_tw":  body.min_temp_water,
                "max_tw":  body.max_temp_water,
                "min_hum": body.min_humidity,
                "max_hum": body.max_humidity,
                "email":   body.alert_email,
            }
        )
        await s.commit()


async def init_push_subscription_table():
    """Tạo bảng lưu Web Push subscription nếu database chưa có migration."""
    session_factory = await _get_session()
    async with session_factory() as s:
        await s.execute(text('CREATE EXTENSION IF NOT EXISTS "pgcrypto"'))
        await s.execute(text("""
            CREATE TABLE IF NOT EXISTS push_subscriptions (
                id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                endpoint        TEXT NOT NULL UNIQUE,
                p256dh          TEXT NOT NULL,
                auth            TEXT NOT NULL,
                expiration_time BIGINT,
                user_agent      TEXT,
                enabled         BOOLEAN DEFAULT true,
                created_at      TIMESTAMPTZ DEFAULT NOW(),
                updated_at      TIMESTAMPTZ DEFAULT NOW(),
                last_success_at TIMESTAMPTZ,
                last_error      TEXT
            )
        """))
        await s.execute(text("""
            CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id
            ON push_subscriptions(user_id)
        """))
        await s.execute(text("""
            CREATE INDEX IF NOT EXISTS idx_push_subscriptions_enabled
            ON push_subscriptions(enabled)
        """))
        await s.commit()


async def save_push_subscription(user_id: str, subscription, user_agent: str = ""):
    """Lưu hoặc cập nhật PushSubscription của user hiện tại."""
    session_factory = await _get_session()
    async with session_factory() as s:
        await s.execute(
            text("""
                INSERT INTO push_subscriptions
                    (user_id, endpoint, p256dh, auth, expiration_time, user_agent, enabled)
                VALUES
                    (:user_id, :endpoint, :p256dh, :auth, :expiration_time, :user_agent, true)
                ON CONFLICT (endpoint) DO UPDATE SET
                    user_id         = EXCLUDED.user_id,
                    p256dh          = EXCLUDED.p256dh,
                    auth            = EXCLUDED.auth,
                    expiration_time = EXCLUDED.expiration_time,
                    user_agent      = EXCLUDED.user_agent,
                    enabled         = true,
                    updated_at      = NOW(),
                    last_error      = NULL
            """),
            {
                "user_id": user_id,
                "endpoint": subscription.endpoint,
                "p256dh": subscription.keys.p256dh,
                "auth": subscription.keys.auth,
                "expiration_time": subscription.expiration_time,
                "user_agent": user_agent[:500] if user_agent else "",
            },
        )
        await s.commit()


async def disable_push_subscription(user_id: str, endpoint: str):
    """Tắt subscription của user, dùng khi người dùng hủy nhận thông báo."""
    session_factory = await _get_session()
    async with session_factory() as s:
        result = await s.execute(
            text("""
                UPDATE push_subscriptions
                SET enabled = false, updated_at = NOW()
                WHERE user_id = :user_id AND endpoint = :endpoint
            """),
            {"user_id": user_id, "endpoint": endpoint},
        )
        await s.commit()
        return result.rowcount


async def get_push_subscriptions_for_user(user_id: str):
    """Lấy danh sách subscription còn hoạt động của một user."""
    session_factory = await _get_session()
    async with session_factory() as s:
        result = await s.execute(
            text("""
                SELECT endpoint, p256dh, auth
                FROM push_subscriptions
                WHERE user_id = :user_id AND enabled = true
            """),
            {"user_id": user_id},
        )
        return [dict(row) for row in result.mappings().all()]


async def list_push_subscriptions(user_id: str, include_all: bool = False):
    """Liệt kê thiết bị đã đăng ký nhận Web Push, không trả full endpoint."""
    where_clause = "" if include_all else "WHERE ps.user_id = :user_id"
    session_factory = await _get_session()
    async with session_factory() as s:
        result = await s.execute(
            text(f"""
                SELECT
                    ps.id::text AS id,
                    ps.user_id::text AS user_id,
                    u.email AS user_email,
                    u.full_name AS user_name,
                    RIGHT(ps.endpoint, 24) AS endpoint_tail,
                    ps.user_agent,
                    ps.enabled,
                    ps.created_at::text AS created_at,
                    ps.updated_at::text AS updated_at,
                    ps.last_success_at::text AS last_success_at,
                    ps.last_error
                FROM push_subscriptions ps
                JOIN users u ON u.id = ps.user_id
                {where_clause}
                ORDER BY ps.updated_at DESC
            """),
            {"user_id": user_id},
        )
        return [dict(row) for row in result.mappings().all()]


async def get_push_subscriptions_for_roles(roles: list[str]):
    """Lấy subscription của các user active theo role."""
    if not roles:
        return []

    stmt = text("""
        SELECT ps.endpoint, ps.p256dh, ps.auth
        FROM push_subscriptions ps
        JOIN users u ON u.id = ps.user_id
        WHERE ps.enabled = true
          AND u.is_active = true
          AND u.role IN :roles
    """).bindparams(bindparam("roles", expanding=True))

    session_factory = await _get_session()
    async with session_factory() as s:
        result = await s.execute(stmt, {"roles": roles})
        return [dict(row) for row in result.mappings().all()]


async def mark_push_subscription_result(
    endpoint: str,
    success: bool,
    error: str | None = None,
    deactivate: bool = False,
):
    """Cập nhật kết quả gửi gần nhất cho subscription."""
    session_factory = await _get_session()
    async with session_factory() as s:
        await s.execute(
            text("""
                UPDATE push_subscriptions
                SET last_success_at = CASE WHEN :success THEN NOW() ELSE last_success_at END,
                    last_error      = :error,
                    enabled         = CASE WHEN :deactivate THEN false ELSE enabled END,
                    updated_at      = NOW()
                WHERE endpoint = :endpoint
            """),
            {
                "endpoint": endpoint,
                "success": success,
                "error": error[:500] if error else None,
                "deactivate": deactivate,
            },
        )
        await s.commit()
