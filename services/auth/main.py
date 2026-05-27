"""
@nhom      : cuaLot-system / Auth Service
@chucnang  : FastAPI Auth Service — Google OAuth2, JWT, RBAC
             - Đăng nhập qua Google OAuth2
             - Phát hành JWT access_token (15 phút) + refresh_token (7 ngày)
             - Phân quyền RBAC: admin / technician / viewer
             - Lưu refresh_token vào Redis
@lienquan  : services/auth/database.py, services/auth/models.py, services/auth/schemas.py
@alias     : auth, oauth2, google, jwt, rbac
"""

import os
import httpx
import redis.asyncio as redis
from datetime import datetime, timedelta
from typing import Optional
from urllib.parse import urlencode

from fastapi import FastAPI, Depends, HTTPException, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db, engine, Base
from models import User, AuditLog
from schemas import (
    UserResponse, UserUpdateRole, TokenResponse,
    GoogleCallbackRequest, AuditLogResponse,
    SecurityStatsResponse
)
import auth_utils

# ── Khởi tạo FastAPI app ──────────────────────────────────────
app = FastAPI(
    title="cuaLot — Auth Service",
    description="Google OAuth2 + JWT + RBAC cho hệ thống nuôi cua lột",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc"
)

# ── CORS ──────────────────────────────────────────────────────
CORS_ORIGINS = os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Redis client ──────────────────────────────────────────────
redis_client: Optional[redis.Redis] = None

# ── Security scheme ───────────────────────────────────────────
security = HTTPBearer()

REFRESH_COOKIE_NAME = os.getenv("REFRESH_TOKEN_COOKIE_NAME", "cuaLot_refresh")
REFRESH_COOKIE_PATH = "/api/v1/auth"


def env_bool(name: str, default: bool = False) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def set_refresh_cookie(response: Response, refresh_token: str):
    """Lưu refresh token trong httpOnly cookie thay vì trả ra frontend JS."""
    refresh_days = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", 7))
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        max_age=refresh_days * 24 * 60 * 60,
        httponly=True,
        secure=env_bool("AUTH_COOKIE_SECURE", True),
        samesite=os.getenv("AUTH_COOKIE_SAMESITE", "lax"),
        path=REFRESH_COOKIE_PATH,
    )


def clear_refresh_cookie(response: Response):
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        path=REFRESH_COOKIE_PATH,
        secure=env_bool("AUTH_COOKIE_SECURE", True),
        samesite=os.getenv("AUTH_COOKIE_SAMESITE", "lax"),
    )


def require_env(name: str) -> str:
    """Đọc biến môi trường bắt buộc và báo lỗi cấu hình rõ ràng."""
    value = os.getenv(name)
    if not value:
        raise HTTPException(
            status_code=500,
            detail=f"Thiếu cấu hình {name}. Kiểm tra file .env và restart service.",
        )
    return value


def google_token_error_detail(error_data: dict) -> str:
    """Chuyển lỗi token endpoint của Google thành thông báo dễ xử lý."""
    error = error_data.get("error")
    description = error_data.get("error_description", "")
    print(f"[Auth] Google token exchange failed: {error} - {description}")

    if error == "invalid_grant":
        return "Mã xác thực Google đã hết hạn hoặc đã được sử dụng. Vui lòng đăng nhập lại."
    if error == "redirect_uri_mismatch":
        return "Google redirect URI không khớp. Kiểm tra GOOGLE_REDIRECT_URI và Authorized redirect URIs trên Google Cloud."
    if error == "invalid_client":
        return "Google Client ID hoặc Client Secret không hợp lệ. Kiểm tra OAuth credentials."
    if error == "invalid_request":
        return "Request OAuth2 không hợp lệ. Kiểm tra authorization code và redirect URI."

    return "Google OAuth2 token exchange thất bại. Vui lòng thử đăng nhập lại."


@app.on_event("startup")
async def startup():
    """Khởi tạo database tables và Redis connection"""
    global redis_client
    
    # Tạo tables PostgreSQL (nếu chưa tồn tại)
    # Bỏ qua lỗi nếu tables đã được tạo qua Supabase SQL Editor
    try:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        print("[Auth] DB schema: OK")
    except Exception as e:
        print(f"[Auth] DB create_all warning (tables có thể đã tồn tại): {e}")

    # Kết nối Redis
    redis_client = redis.Redis(
        host=os.getenv("REDIS_HOST", "redis"),
        port=int(os.getenv("REDIS_PORT", 6379)),
        password=os.getenv("REDIS_PASS"),
        decode_responses=True
    )
    await redis_client.ping()
    print("[Auth] Startup OK — DB + Redis connected")


@app.on_event("shutdown")
async def shutdown():
    """Đóng kết nối khi shutdown"""
    if redis_client:
        await redis_client.close()


# ==============================================================
# Health Check
# ==============================================================
@app.get("/health", tags=["health"])
async def health_check():
    """Health check endpoint cho Docker healthcheck"""
    return {"status": "ok", "service": "auth-service"}


# ==============================================================
# OAuth2 Flow
# ==============================================================
@app.get("/api/v1/auth/google/url", tags=["oauth2"])
async def get_google_auth_url():
    """
    Tạo URL đăng nhập Google OAuth2
    Frontend redirect user đến URL này
    """
    GOOGLE_CLIENT_ID = require_env("GOOGLE_CLIENT_ID")
    REDIRECT_URI = require_env("GOOGLE_REDIRECT_URI")

    query = urlencode({
        "client_id": GOOGLE_CLIENT_ID,
        "redirect_uri": REDIRECT_URI,
        "response_type": "code",
        "scope": "openid email profile",
        "access_type": "offline",
        "prompt": "consent",
    })
    url = f"https://accounts.google.com/o/oauth2/v2/auth?{query}"
    return {"auth_url": url}


@app.post("/api/v1/auth/callback", response_model=TokenResponse, tags=["oauth2"])
async def google_callback(
    body: GoogleCallbackRequest,
    response: Response,
    request: Request,
    db: AsyncSession = Depends(get_db)
):
    """
    Nhận authorization code từ Google
    Đổi code lấy token, tạo JWT cho user
    
    Flow:
    1. Đổi code → Google access_token
    2. Lấy user profile từ Google
    3. Tìm/tạo user trong PostgreSQL
    4. Tạo JWT + refresh_token
    5. Lưu refresh_token vào Redis
    """
    GOOGLE_CLIENT_ID     = require_env("GOOGLE_CLIENT_ID")
    GOOGLE_CLIENT_SECRET = require_env("GOOGLE_CLIENT_SECRET")
    REDIRECT_URI         = require_env("GOOGLE_REDIRECT_URI")
    
    # ── Bước 1: Đổi code lấy Google token ────────────────────
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            token_resp = await client.post(
                "https://oauth2.googleapis.com/token",
                data={
                    "code":          body.code,
                    "client_id":     GOOGLE_CLIENT_ID,
                    "client_secret": GOOGLE_CLIENT_SECRET,
                    "redirect_uri":  REDIRECT_URI,
                    "grant_type":    "authorization_code",
                }
            )
    except httpx.RequestError as e:
        print(f"[Auth] Google token endpoint request failed: {e}")
        raise HTTPException(
            status_code=502,
            detail="Không kết nối được Google OAuth2 token endpoint. Vui lòng thử lại.",
        )
    
    if token_resp.status_code != 200:
        try:
            error_data = token_resp.json()
        except ValueError:
            error_data = {"error": "unknown", "error_description": token_resp.text[:200]}
        raise HTTPException(status_code=400, detail=google_token_error_detail(error_data))
    
    token_data = token_resp.json()
    google_access_token = token_data.get("access_token")
    
    # ── Bước 2: Lấy profile từ Google ────────────────────────
    async with httpx.AsyncClient() as client:
        profile_resp = await client.get(
            "https://www.googleapis.com/oauth2/v2/userinfo",
            headers={"Authorization": f"Bearer {google_access_token}"}
        )
    
    if profile_resp.status_code != 200:
        raise HTTPException(status_code=400, detail="Không lấy được profile Google")
    
    profile = profile_resp.json()
    google_id = profile["id"]
    email     = profile["email"]
    full_name = profile.get("name", "")
    avatar    = profile.get("picture", "")
    
    # ── Bước 3: Tìm hoặc tạo user ────────────────────────────
    from sqlalchemy import select, func
    result = await db.execute(select(User).where(User.google_id == google_id))
    user = result.scalar_one_or_none()
    
    if user is None:
        admin_count = (await db.execute(
            select(func.count()).select_from(User).where(User.role == "admin")
        )).scalar()
        first_user_bootstrap = admin_count == 0

        # User mới: sau khi hệ thống đã có admin thì cần admin duyệt.
        # User đầu tiên vẫn được active để có thể gọi setup-admin.
        user = User(
            google_id=google_id,
            email=email,
            full_name=full_name,
            avatar_url=avatar,
            role="viewer",
            is_active=first_user_bootstrap,
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)

        if not first_user_bootstrap:
            db.add(AuditLog(
                user_id=user.id,
                action="auth.pending",
                detail={"method": "google_oauth2", "email": email},
                ip_address=str(request.client.host),
            ))
            await db.commit()
            raise HTTPException(
                status_code=403,
                detail="Tài khoản đang chờ admin duyệt trước khi được truy cập hệ thống.",
            )
    else:
        # Cập nhật thông tin profile
        user.full_name  = full_name
        user.avatar_url = avatar
        if not user.is_active:
            await db.commit()
            raise HTTPException(
                status_code=403,
                detail="Tài khoản chưa được kích hoạt hoặc đã bị vô hiệu hóa. Liên hệ admin.",
            )
        user.last_login = datetime.utcnow()
    
    await db.commit()
    await db.refresh(user)
    
    # ── Bước 4: Tạo JWT tokens ────────────────────────────────
    access_token  = auth_utils.create_access_token({"sub": str(user.id), "role": user.role})
    refresh_token = auth_utils.create_refresh_token({"sub": str(user.id)})
    
    # ── Bước 5: Lưu refresh_token vào Redis ──────────────────
    REFRESH_DAYS = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", 7))
    await redis_client.setex(
        f"refresh:{user.id}",
        timedelta(days=REFRESH_DAYS),
        refresh_token
    )
    set_refresh_cookie(response, refresh_token)
    
    # Ghi audit log
    audit = AuditLog(
        user_id=user.id,
        action="auth.login",
        detail={"method": "google_oauth2", "email": email},
        ip_address=str(request.client.host)
    )
    db.add(audit)
    await db.commit()
    
    return TokenResponse(
        access_token=access_token,
        refresh_token=None,
        token_type="bearer",
        user=UserResponse.from_orm(user)
    )


@app.post("/api/v1/auth/refresh", response_model=TokenResponse, tags=["oauth2"])
async def refresh_token(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db)
):
    """
    Làm mới access_token bằng refresh_token
    Frontend tự động gọi khi nhận 401
    """
    # Ưu tiên httpOnly cookie; body chỉ giữ để tương thích client cũ.
    old_refresh_token = request.cookies.get(REFRESH_COOKIE_NAME)
    if not old_refresh_token:
        try:
            body = await request.json()
        except Exception:
            body = {}
        old_refresh_token = body.get("refresh_token")
    
    if not old_refresh_token:
        raise HTTPException(status_code=401, detail="Thiếu refresh_token")
    
    # Verify refresh_token
    payload = auth_utils.verify_token(old_refresh_token)
    if not payload or payload.get("type") != "refresh":
        raise HTTPException(status_code=401, detail="Refresh token không hợp lệ")
    
    user_id = payload.get("sub")
    
    # Kiểm tra Redis — token có còn hợp lệ không
    stored = await redis_client.get(f"refresh:{user_id}")
    if stored != old_refresh_token:
        raise HTTPException(status_code=401, detail="Refresh token đã hết hạn hoặc bị thu hồi")
    
    # Lấy user từ DB
    from sqlalchemy import select
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="User không tồn tại hoặc bị vô hiệu hóa")
    
    # Tạo token mới
    new_access_token  = auth_utils.create_access_token({"sub": str(user.id), "role": user.role})
    new_refresh_token = auth_utils.create_refresh_token({"sub": str(user.id)})
    
    # Cập nhật Redis
    REFRESH_DAYS = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", 7))
    await redis_client.setex(f"refresh:{user.id}", timedelta(days=REFRESH_DAYS), new_refresh_token)
    set_refresh_cookie(response, new_refresh_token)
    
    return TokenResponse(
        access_token=new_access_token,
        refresh_token=None,
        token_type="bearer",
        user=UserResponse.from_orm(user)
    )


@app.post("/api/v1/auth/logout", tags=["oauth2"])
async def logout(
    response: Response,
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: AsyncSession = Depends(get_db)
):
    """Đăng xuất — xóa refresh_token khỏi Redis"""
    payload = auth_utils.verify_token(credentials.credentials)
    if payload:
        user_id = payload.get("sub")
        await redis_client.delete(f"refresh:{user_id}")
    clear_refresh_cookie(response)
    return {"message": "Đăng xuất thành công"}


# ==============================================================
# User Management (Admin only)
# ==============================================================
@app.get("/api/v1/auth/users", response_model=list[UserResponse], tags=["users"])
async def list_users(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: AsyncSession = Depends(get_db)
):
    """Danh sách tất cả user — chỉ admin"""
    payload = auth_utils.require_role(credentials.credentials, ["admin"])
    from sqlalchemy import select
    result = await db.execute(select(User).order_by(User.created_at.desc()))
    users = result.scalars().all()
    return [UserResponse.from_orm(u) for u in users]


@app.put("/api/v1/auth/users/{user_id}/role", response_model=UserResponse, tags=["users"])
async def update_user_role(
    user_id: str,
    body: UserUpdateRole,
    request: Request,
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: AsyncSession = Depends(get_db)
):
    """Cập nhật role user — chỉ admin"""
    admin_payload = auth_utils.require_role(credentials.credentials, ["admin"])
    admin_id = admin_payload.get("sub")
    
    from sqlalchemy import select
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    
    if not user:
        raise HTTPException(status_code=404, detail="User không tìm thấy")
    
    old_role = user.role
    user.role = body.role
    
    # Ghi audit log
    audit = AuditLog(
        user_id=admin_id,
        action="user.role_change",
        detail={"target_user": user_id, "old_role": old_role, "new_role": body.role},
        ip_address=str(request.client.host)
    )
    db.add(audit)
    await db.commit()
    await db.refresh(user)
    
    return UserResponse.from_orm(user)


@app.put("/api/v1/auth/users/{user_id}/active", tags=["users"])
async def toggle_user_active(
    user_id: str,
    request: Request,
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: AsyncSession = Depends(get_db)
):
    """Bật/tắt trạng thái user — chỉ admin"""
    admin_payload = auth_utils.require_role(credentials.credentials, ["admin"])
    
    from sqlalchemy import select
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    
    if not user:
        raise HTTPException(status_code=404, detail="User không tìm thấy")
    
    user.is_active = not user.is_active
    if not user.is_active:
        await redis_client.delete(f"refresh:{user.id}")
    db.add(AuditLog(
        user_id=admin_payload.get("sub"),
        action="user.active_toggle",
        detail={"target_user": user_id, "is_active": user.is_active},
        ip_address=str(request.client.host),
    ))
    await db.commit()
    
    return {"user_id": user_id, "is_active": user.is_active}


@app.get("/api/v1/auth/me", response_model=UserResponse, tags=["users"])
async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: AsyncSession = Depends(get_db)
):
    """Lấy thông tin user hiện tại từ JWT"""
    payload = auth_utils.verify_token(credentials.credentials)
    if not payload or payload.get("type") != "access":
        raise HTTPException(status_code=401, detail="Token không hợp lệ")
    
    user_id = payload.get("sub")
    from sqlalchemy import select
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    
    if not user:
        raise HTTPException(status_code=404, detail="User không tìm thấy")
    
    return UserResponse.from_orm(user)


# ==============================================================
# Admin Setup (lần đầu tiên)
# ==============================================================
@app.post("/api/v1/auth/setup-admin", tags=["admin"])
async def setup_admin(
    response: Response,
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: AsyncSession = Depends(get_db)
):
    """
    Nâng user hiện tại lên admin — CHỈ hoạt động khi DB chưa có admin nào.
    Đây là endpoint khởi tạo admin đầu tiên cho hệ thống.
    Sau khi có admin, endpoint này tự động vô hiệu hóa.
    """
    from sqlalchemy import select, func

    # Kiểm tra đã có admin chưa
    admin_count = await db.execute(
        select(func.count()).select_from(User).where(User.role == "admin")
    )
    if admin_count.scalar() > 0:
        raise HTTPException(
            status_code=403,
            detail="Hệ thống đã có admin. Liên hệ admin hiện tại để được phân quyền."
        )

    # Verify token hiện tại
    payload = auth_utils.verify_token(credentials.credentials)
    if not payload or payload.get("type") != "access":
        raise HTTPException(status_code=401, detail="Token không hợp lệ")

    user_id = payload.get("sub")
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()

    if not user:
        raise HTTPException(status_code=404, detail="User không tìm thấy")

    # Nâng cấp lên admin
    user.role = "admin"
    db.add(AuditLog(
        user_id=user.id,
        action="admin.setup",
        detail={"email": user.email, "note": "Admin đầu tiên được khởi tạo"}
    ))
    await db.commit()
    await db.refresh(user)

    # Tạo lại token mới với role admin
    new_access_token = auth_utils.create_access_token({"sub": str(user.id), "role": "admin"})
    new_refresh_token = auth_utils.create_refresh_token({"sub": str(user.id)})

    REFRESH_DAYS = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", 7))
    await redis_client.setex(f"refresh:{user.id}", timedelta(days=REFRESH_DAYS), new_refresh_token)
    set_refresh_cookie(response, new_refresh_token)

    return {
        "message": "Đã thiết lập admin thành công",
        "access_token": new_access_token,
        "refresh_token": None,
        "user": UserResponse.from_orm(user)
    }


# ==============================================================
# Audit Logs (Admin only)
# ==============================================================
@app.get("/api/v1/auth/audit-logs", response_model=list[AuditLogResponse], tags=["security"])
async def get_audit_logs(
    action: Optional[str] = None,
    user_id: Optional[str] = None,
    limit: int = 100,
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: AsyncSession = Depends(get_db)
):
    """
    Xem nhật ký hoạt động — chỉ admin.
    Hỗ trợ filter theo action (auth.login, user.role_change, ...) và user_id.
    """
    auth_utils.require_role(credentials.credentials, ["admin"])

    from sqlalchemy import select
    query = select(AuditLog).order_by(AuditLog.created_at.desc()).limit(min(limit, 500))

    if action:
        query = query.where(AuditLog.action == action)
    if user_id:
        query = query.where(AuditLog.user_id == user_id)

    result = await db.execute(query)
    logs = result.scalars().all()

    return [AuditLogResponse.from_orm(log) for log in logs]


@app.get("/api/v1/auth/security/stats", response_model=SecurityStatsResponse, tags=["security"])
async def get_security_stats(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: AsyncSession = Depends(get_db)
):
    """
    Thống kê bảo mật tổng quan — chỉ admin.
    Gồm: tổng user, user active, login hôm nay, tổng audit log.
    """
    auth_utils.require_role(credentials.credentials, ["admin"])

    from sqlalchemy import select, func

    # Tổng user
    total_users = (await db.execute(
        select(func.count()).select_from(User)
    )).scalar()

    # User active
    active_users = (await db.execute(
        select(func.count()).select_from(User).where(User.is_active == True)
    )).scalar()

    # Login hôm nay
    today = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
    logins_today = (await db.execute(
        select(func.count()).select_from(AuditLog)
        .where(AuditLog.action == "auth.login")
        .where(AuditLog.created_at >= today)
    )).scalar()

    # Tổng audit log
    total_audit = (await db.execute(
        select(func.count()).select_from(AuditLog)
    )).scalar()

    # Role phân bổ
    role_counts = {}
    for role in ["admin", "technician", "viewer"]:
        count = (await db.execute(
            select(func.count()).select_from(User).where(User.role == role)
        )).scalar()
        role_counts[role] = count

    # Recent activities (5 mới nhất)
    recent_result = await db.execute(
        select(AuditLog).order_by(AuditLog.created_at.desc()).limit(5)
    )
    recent_logs = recent_result.scalars().all()

    return SecurityStatsResponse(
        total_users=total_users,
        active_users=active_users,
        logins_today=logins_today,
        total_audit_logs=total_audit,
        role_distribution=role_counts,
        recent_activities=[AuditLogResponse.from_orm(l) for l in recent_logs]
    )


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8001)
