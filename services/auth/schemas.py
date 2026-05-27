"""
@nhom      : cuaLot-system / Auth Service
@chucnang  : Pydantic schemas cho request/response validation
             - UserResponse: dữ liệu user trả về client
             - TokenResponse: JWT tokens sau đăng nhập
             - UserUpdateRole: request thay đổi role
             - GoogleCallbackRequest: nhận code từ Google
@lienquan  : services/auth/main.py, services/auth/models.py
@alias     : schemas, pydantic, validation, dto
"""

from datetime import datetime
from typing import Optional
from pydantic import BaseModel, EmailStr, field_validator


class UserResponse(BaseModel):
    """Dữ liệu user trả về client — loại bỏ thông tin nhạy cảm"""
    id:         str
    email:      str
    full_name:  Optional[str] = None
    avatar_url: Optional[str] = None
    role:       str
    is_active:  bool
    created_at: datetime
    last_login: Optional[datetime] = None

    class Config:
        from_attributes = True  # Hỗ trợ ORM model

    @classmethod
    def from_orm(cls, user):
        return cls(
            id=str(user.id),
            email=user.email,
            full_name=user.full_name,
            avatar_url=user.avatar_url,
            role=user.role,
            is_active=user.is_active,
            created_at=user.created_at,
            last_login=user.last_login,
        )


class TokenResponse(BaseModel):
    """Response sau khi đăng nhập thành công"""
    access_token:  str
    refresh_token: Optional[str] = None
    token_type:    str = "bearer"
    user:          UserResponse


class GoogleCallbackRequest(BaseModel):
    """Request body khi nhận authorization code từ Google"""
    code: str


class UserUpdateRole(BaseModel):
    """Request body để thay đổi role user"""
    role: str

    @field_validator("role")
    @classmethod
    def validate_role(cls, v):
        allowed = {"admin", "technician", "viewer"}
        if v not in allowed:
            raise ValueError(f"Role phải là một trong: {allowed}")
        return v


class RefreshTokenRequest(BaseModel):
    """Request body để làm mới access_token"""
    refresh_token: str


class AuditLogResponse(BaseModel):
    """Dữ liệu audit log trả về cho admin — xem nhật ký bảo mật"""
    id:         int
    user_id:    Optional[str] = None
    action:     str
    detail:     Optional[dict] = None
    ip_address: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True

    @classmethod
    def from_orm(cls, log):
        return cls(
            id=log.id,
            user_id=str(log.user_id) if log.user_id else None,
            action=log.action,
            detail=log.detail,
            ip_address=str(log.ip_address) if log.ip_address else None,
            created_at=log.created_at,
        )


class SecurityStatsResponse(BaseModel):
    """Thống kê bảo mật tổng quan — dùng cho Security Dashboard"""
    total_users:       int
    active_users:      int
    logins_today:      int
    total_audit_logs:  int
    role_distribution: dict       # {"admin": 1, "technician": 2, "viewer": 5}
    recent_activities: list[AuditLogResponse]
