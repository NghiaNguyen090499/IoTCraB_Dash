"""
@nhom      : cuaLot-system / Device Control Service
@chucnang  : JWT auth verify — xác thực token và phân quyền RBAC
             - verify_token(): giải mã JWT, trả payload hoặc None
             - require_role(): kiểm tra role, raise 401/403
             - get_current_user(): FastAPI dependency trả payload từ Bearer token
             - require_viewer(): dependency cho read endpoints (tất cả role)
             - require_technician(): dependency cho write endpoints (admin + technician)
@input     : token (str) — JWT token string
@output    : dict — payload {sub, role, exp, type}
@lienquan  : services/device-control/main.py, services/auth/auth_utils.py
@alias     : auth, jwt, verify, rbac, middleware
"""

import os
from typing import Optional
from jose import JWTError, jwt
from fastapi import HTTPException, status, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

# Cấu hình JWT — phải đồng bộ với auth service
JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY")
JWT_ALGORITHM  = os.getenv("JWT_ALGORITHM", "HS256")

if not JWT_SECRET_KEY or JWT_SECRET_KEY in ("CHANGE_ME_IN_PRODUCTION", "CHANGE_ME"):
    raise RuntimeError(
        "[FATAL] JWT_SECRET_KEY chưa được cấu hình hoặc đang dùng giá trị mặc định. "
        "Tạo secret key bằng: openssl rand -hex 32"
    )

# Security scheme dùng chung
security = HTTPBearer()


def verify_token(token: str) -> Optional[dict]:
    """
    Giải mã JWT token
    @input  token (str) — JWT token
    @output dict | None — payload nếu hợp lệ
    """
    try:
        payload = jwt.decode(token, JWT_SECRET_KEY, algorithms=[JWT_ALGORITHM])
        return payload
    except JWTError:
        return None


def require_role(token: str, allowed_roles: list) -> dict:
    """
    Kiểm tra token + role — raise 401/403 nếu không hợp lệ
    @input  token (str) — JWT token
    @input  allowed_roles (list) — danh sách roles được phép
    @output dict — payload nếu có quyền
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
    if payload.get("role") not in allowed_roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Không đủ quyền. Yêu cầu: {allowed_roles}, hiện có: {payload.get('role')}"
        )
    return payload


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security)
) -> dict:
    """
    FastAPI dependency — trả payload user từ Bearer token
    Dùng cho mọi endpoint cần xác thực
    @output dict — {sub, role, ...}
    """
    payload = verify_token(credentials.credentials)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token không hợp lệ hoặc đã hết hạn"
        )
    return payload


def require_viewer(
    credentials: HTTPAuthorizationCredentials = Depends(security)
) -> dict:
    """
    Dependency cho read endpoints — tất cả role đều được truy cập
    @output dict — payload user
    """
    return require_role(credentials.credentials, ["admin", "technician", "viewer"])


def require_technician(
    credentials: HTTPAuthorizationCredentials = Depends(security)
) -> dict:
    """
    Dependency cho write/control endpoints — chỉ admin + technician
    @output dict — payload user
    """
    return require_role(credentials.credentials, ["admin", "technician"])


def require_admin(
    credentials: HTTPAuthorizationCredentials = Depends(security)
) -> dict:
    """
    Dependency cho admin-only endpoints
    @output dict — payload user
    """
    return require_role(credentials.credentials, ["admin"])
