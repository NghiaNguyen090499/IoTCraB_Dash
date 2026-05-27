"""
@nhom      : cuaLot-system / Auth Service
@chucnang  : Database async engine cho Auth Service
@lienquan  : services/auth/models.py, services/auth/main.py
@alias     : database, sqlalchemy, session, postgresql
"""

import os
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase

from urllib.parse import quote_plus as _qp
import ssl as _ssl

DB_USER = os.getenv("DB_USER", "cuaLot_user")
DB_PASS = os.getenv("DB_PASS", "password")
DB_HOST = os.getenv("DB_HOST", "postgres")
DB_PORT = os.getenv("DB_PORT", "5432")
DB_NAME = os.getenv("DB_NAME", "cuaLot")
DB_SSL_MODE = os.getenv("DB_SSL_MODE", "verify-full").strip().lower()
DB_SSL_ROOT_CERT = os.getenv("DB_SSL_ROOT_CERT") or None

def _db_ssl_context():
    """Tạo SSL context cho asyncpg; mặc định verify-full qua hostname."""
    if DB_SSL_MODE in {"disable", "disabled", "false", "0", "off"}:
        return None

    ctx = _ssl.create_default_context(cafile=DB_SSL_ROOT_CERT)
    ctx.check_hostname = True
    ctx.verify_mode = _ssl.CERT_REQUIRED
    return ctx


# Encode password tránh ký tự đặc biệt như @.
# prepared_statement_cache_size=0 bắt buộc khi dùng Supabase Transaction Pooler.
# Không resolve DB_HOST sang IP để TLS hostname verification hoạt động đúng.
DATABASE_URL = (
    f"postgresql+asyncpg://{_qp(DB_USER)}:{_qp(DB_PASS)}"
    f"@{DB_HOST}:{DB_PORT}/{DB_NAME}"
    f"?prepared_statement_cache_size=0"
)

engine = create_async_engine(
    DATABASE_URL,
    echo=False,
    pool_size=10,
    max_overflow=20,
    pool_pre_ping=True,    # Kiểm tra connection trước khi dùng lại, tránh lỗi "connection is closed"
    pool_recycle=300,      # Supabase/pooler có thể đóng connection idle; recycle sớm cho ổn định
    # Cần cả 2: URL param (SQLAlchemy dialect) + connect_args (asyncpg native)
    connect_args={
        "statement_cache_size": 0,
        "ssl": _db_ssl_context(),
        "server_settings": {"search_path": "public"},
    },
)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
)

class Base(DeclarativeBase):
    pass

async def get_db():
    """FastAPI dependency — async database session"""
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()
