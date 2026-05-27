"""
@nhom      : cuaLot-system / Auth Service
@chucnang  : SQLAlchemy async models cho Auth Service
             - User: thông tin người dùng + role RBAC
             - AuditLog: ghi lại mọi hành động quan trọng
@lienquan  : services/auth/database.py, services/auth/main.py
@alias     : models, orm, sqlalchemy, user, audit
"""

import uuid
from datetime import datetime
from sqlalchemy import (
    Column, String, Boolean, Text, DateTime,
    BigInteger, ForeignKey, JSON
)
from sqlalchemy.dialects.postgresql import UUID, INET
from sqlalchemy.orm import relationship
from database import Base


class User(Base):
    """
    Bảng người dùng — lưu thông tin OAuth2 Google và role RBAC
    """
    __tablename__ = "users"

    # Khóa chính UUID
    id         = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    google_id  = Column(String(255), unique=True, nullable=False, index=True)
    email      = Column(String(255), unique=True, nullable=False, index=True)
    full_name  = Column(String(255), nullable=True)
    avatar_url = Column(Text, nullable=True)

    # RBAC role — chỉ 3 giá trị hợp lệ
    role       = Column(String(50), nullable=False, default="viewer")

    # Trạng thái
    is_active  = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=datetime.utcnow)
    last_login = Column(DateTime(timezone=True), nullable=True)

    # Relationship
    audit_logs = relationship("AuditLog", back_populates="user")

    def __repr__(self):
        return f"<User {self.email} [{self.role}]>"


class AuditLog(Base):
    """
    Bảng audit log — ghi nhận mọi hành động quan trọng
    action examples: 'auth.login', 'relay.on', 'user.role_change'
    """
    __tablename__ = "audit_log"

    id         = Column(BigInteger, primary_key=True, autoincrement=True)
    user_id    = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    action     = Column(String(255), nullable=False, index=True)
    detail     = Column(JSON, nullable=True)       # Chi tiết hành động dạng JSON
    ip_address = Column(INET, nullable=True)
    created_at = Column(DateTime(timezone=True), default=datetime.utcnow, index=True)

    # Relationship
    user       = relationship("User", back_populates="audit_logs")

    def __repr__(self):
        return f"<AuditLog {self.action} by {self.user_id}>"
