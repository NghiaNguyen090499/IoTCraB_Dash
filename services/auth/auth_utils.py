"""
@nhom      : cuaLot-system / Auth Service
@chucnang  : Utility functions cho JWT và RBAC
             - Tạo access_token (15 phút)
             - Tạo refresh_token (7 ngày)
             - Verify token
             - Require role decorator
@input     : payload (dict) — dữ liệu muốn encode vào token
@output    : str — JWT token string
@lienquan  : services/auth/main.py
@alias     : jwt, token, auth, rbac, permission
"""

import os
from datetime import datetime, timedelta
from typing import Optional
from jose import JWTError, jwt
from fastapi import HTTPException, status


# Cấu hình JWT từ environment — bắt buộc phải cấu hình trong .env
JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY")
JWT_ALGORITHM  = os.getenv("JWT_ALGORITHM", "HS256")
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", 15))
REFRESH_TOKEN_EXPIRE_DAYS   = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", 7))

# Kiểm tra bắt buộc — không cho phép chạy khi chưa cấu hình secret key
if not JWT_SECRET_KEY or JWT_SECRET_KEY in ("CHANGE_ME_IN_PRODUCTION", "CHANGE_ME"):
    raise RuntimeError(
        "[FATAL] JWT_SECRET_KEY chưa được cấu hình hoặc đang dùng giá trị mặc định. "
        "Tạo secret key bằng: openssl rand -hex 32"
    )


def create_access_token(payload: dict) -> str:
    """
    Tạo JWT access_token với thời hạn ngắn
    @input  payload (dict) — {"sub": user_id, "role": role_name}
    @output str — JWT token
    """
    data = payload.copy()
    data["exp"] = datetime.utcnow() + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    data["type"] = "access"
    return jwt.encode(data, JWT_SECRET_KEY, algorithm=JWT_ALGORITHM)


def create_refresh_token(payload: dict) -> str:
    """
    Tạo JWT refresh_token với thời hạn dài
    @input  payload (dict) — {"sub": user_id}
    @output str — JWT token
    """
    data = payload.copy()
    data["exp"]  = datetime.utcnow() + timedelta(days=REFRESH_TOKEN_EXPIRE_DAYS)
    data["type"] = "refresh"
    return jwt.encode(data, JWT_SECRET_KEY, algorithm=JWT_ALGORITHM)


def verify_token(token: str) -> Optional[dict]:
    """
    Verify và decode JWT token
    @input  token (str) — JWT token string
    @output dict | None — payload nếu hợp lệ, None nếu không
    """
    try:
        payload = jwt.decode(token, JWT_SECRET_KEY, algorithms=[JWT_ALGORITHM])
        return payload
    except JWTError:
        return None


def require_role(token: str, allowed_roles: list[str]) -> dict:
    """
    Kiểm tra quyền — raise 403 nếu không đủ quyền
    @input  token (str)          — JWT token
    @input  allowed_roles (list) — danh sách roles được phép
    @output dict — payload nếu có quyền
    @raises HTTPException 401/403
    """
    payload = verify_token(token)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token không hợp lệ hoặc đã hết hạn"
        )
    if payload.get("type") != "access":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token không phải access token"
        )
    
    user_role = payload.get("role", "")
    if user_role not in allowed_roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Không có quyền truy cập. Yêu cầu: {allowed_roles}, hiện có: {user_role}"
        )
    
    return payload


def get_user_role(token: str) -> Optional[str]:
    """
    Lấy role từ token (không raise exception)
    @input  token (str) — JWT token
    @output str | None — tên role hoặc None
    """
    payload = verify_token(token)
    if payload:
        return payload.get("role")
    return None
