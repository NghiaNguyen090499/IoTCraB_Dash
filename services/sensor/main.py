"""
@nhom      : cuaLot-system / Sensor Service
@chucnang  : FastAPI Sensor Service — nhận MQTT, lưu InfluxDB, REST API
             - Subscribe MQTT topics: cuaLot/+/sensor/#
             - Validate dữ liệu range check
             - Lưu vào InfluxDB time-series
             - Expose REST API query lịch sử
@lienquan  : services/sensor/mqtt_handler.py, services/sensor/influx.py
@alias     : sensor, mqtt, influxdb, timeseries, api
"""

import os
import asyncio
from fastapi import FastAPI, HTTPException, Depends, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from datetime import datetime
from typing import Optional
from auth_verify import require_viewer, require_admin, require_technician

from mqtt_handler import start_mqtt_listener
from influx import InfluxClient
from schemas import (
    PushSubscriptionCreate,
    PushSubscriptionDelete,
    PushTestRequest,
    SensorLatest,
    SensorHistory,
    ThresholdUpdate,
    VapidPublicKeyResponse,
)
from push_service import (
    build_alert_payload,
    get_vapid_public_key,
    is_web_push_configured,
    send_push_to_user,
)

app = FastAPI(
    title="cuaLot — Sensor Service",
    description="Nhận dữ liệu cảm biến từ MQTT, lưu InfluxDB, REST API query",
    version="1.0.0"
)

CORS_ORIGINS = os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

security = HTTPBearer()
influx = InfluxClient()


@app.on_event("startup")
async def startup():
    """Khởi động MQTT listener trong background task"""
    await influx.connect()
    try:
        from db import init_push_subscription_table
        await init_push_subscription_table()
    except Exception as e:
        print(f"[Sensor] Push subscription table init warning: {e}")
    asyncio.create_task(start_mqtt_listener(influx))
    print("[Sensor] Startup OK — MQTT listener started")


@app.on_event("shutdown")
async def shutdown():
    await influx.close()


@app.get("/health")
async def health():
    return {"status": "ok", "service": "sensor-service"}


# ==============================================================
# REST API Endpoints
# ==============================================================

@app.get("/api/v1/sensors/{device_id}/latest", response_model=SensorLatest)
async def get_latest(device_id: str, user: dict = Depends(require_viewer)):
    """Lấy dữ liệu cảm biến mới nhất của một device — yêu cầu đăng nhập"""
    data = await influx.query_latest(device_id)
    if not data:
        raise HTTPException(status_code=404, detail=f"Không tìm thấy dữ liệu cho device: {device_id}")
    return data


@app.get("/api/v1/sensors/{device_id}/history")
async def get_history(
    device_id: str,
    from_time: str = Query(alias="from", description="ISO8601 start time"),
    to_time: str   = Query(alias="to",   description="ISO8601 end time"),
    interval: str  = Query(default="1m", description="Aggregation interval: 1m, 5m, 1h"),
    user: dict = Depends(require_viewer)
):
    """
    Lấy lịch sử cảm biến theo khoảng thời gian
    Tự động aggregate theo interval (mean)
    """
    try:
        data = await influx.query_history(device_id, from_time, to_time, interval)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    return {"device_id": device_id, "data": data}


@app.get("/api/v1/sensors/devices")
async def list_devices(user: dict = Depends(require_viewer)):
    """Danh sách tất cả devices và trạng thái last_seen — yêu cầu đăng nhập"""
    devices = await influx.query_devices()
    return {"devices": devices}


@app.post("/api/v1/sensors/thresholds")
async def update_thresholds(
    body: ThresholdUpdate,
    credentials: HTTPAuthorizationCredentials = Depends(security)
):
    """Cập nhật ngưỡng cảnh báo — chỉ admin"""
    # Verify token + role (gọi Auth Service hoặc verify JWT trực tiếp)
    from auth_verify import require_role
    require_role(credentials.credentials, ["admin"])

    # Lưu vào PostgreSQL (bảng alert_config)
    from db import save_threshold
    await save_threshold(body)
    return {"saved": True, "device_id": body.device_id}


# ==============================================================
# Web Push Notification Endpoints
# ==============================================================

@app.get("/api/v1/notifications/vapid-public-key", response_model=VapidPublicKeyResponse)
async def get_web_push_public_key(user: dict = Depends(require_viewer)):
    """Trả public VAPID key để browser subscribe Web Push."""
    public_key = get_vapid_public_key()
    if not public_key:
        raise HTTPException(
            status_code=503,
            detail="Web Push chưa được cấu hình VAPID_PUBLIC_KEY",
        )
    return {"public_key": public_key}


@app.post("/api/v1/notifications/subscriptions")
async def create_push_subscription(
    body: PushSubscriptionCreate,
    request: Request,
    user: dict = Depends(require_viewer),
):
    """Lưu PushSubscription của thiết bị hiện tại."""
    from db import save_push_subscription

    await save_push_subscription(
        user_id=user["sub"],
        subscription=body,
        user_agent=request.headers.get("user-agent", ""),
    )
    return {"saved": True}


@app.get("/api/v1/notifications/subscriptions")
async def list_notification_subscriptions(
    all: bool = Query(default=False, description="Admin xem tất cả subscriptions"),
    user: dict = Depends(require_viewer),
):
    """Liệt kê thiết bị đã đăng ký nhận thông báo."""
    from db import list_push_subscriptions

    include_all = all and user.get("role") == "admin"
    subscriptions = await list_push_subscriptions(user_id=user["sub"], include_all=include_all)
    return {"subscriptions": subscriptions}


@app.delete("/api/v1/notifications/subscriptions")
async def delete_push_subscription(
    body: PushSubscriptionDelete,
    user: dict = Depends(require_viewer),
):
    """Tắt PushSubscription khi người dùng hủy nhận thông báo."""
    from db import disable_push_subscription

    disabled = await disable_push_subscription(user_id=user["sub"], endpoint=body.endpoint)
    return {"disabled": disabled}


@app.post("/api/v1/notifications/test")
async def send_test_push(
    body: PushTestRequest,
    user: dict = Depends(require_viewer),
):
    """Gửi thử một Web Push tới user hiện tại."""
    if not is_web_push_configured():
        raise HTTPException(
            status_code=503,
            detail="Web Push chưa sẵn sàng. Kiểm tra pywebpush, VAPID_PUBLIC_KEY và VAPID_PRIVATE_KEY.",
        )

    payload = build_alert_payload(
        alert_type="test",
        device_id="dashboard",
        title=body.title or "cuaLot IoT",
        body=body.body or "Thông báo thử nghiệm từ hệ thống cảnh báo",
        severity="info",
    )
    summary = await send_push_to_user(user["sub"], payload)
    return {
        "attempted": summary.attempted,
        "sent": summary.sent,
        "failed": summary.failed,
        "disabled": summary.disabled,
    }
