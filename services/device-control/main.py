"""
@nhom      : cuaLot-system / Device Control Service
@chucnang  : FastAPI Device Control Service — điều khiển relay qua MQTT
             - Nhận lệnh REST từ Dashboard
             - Kiểm tra RBAC (admin/technician)
             - Publish MQTT control/relay
             - Ghi audit_log vào PostgreSQL
             - Lên lịch tự động (APScheduler)
@lienquan  : services/device-control/control.py, services/device-control/scheduler.py
@alias     : control, relay, mqtt, schedule, device
"""

import os
import asyncio
import logging
from fastapi import FastAPI, HTTPException, Depends, Request, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

from control import MQTTController
from scheduler import RelayScheduler
from automation import AutomationEngine
from db import ControlDB
from schemas import (
    RelayCommand, IRCommand, CameraCommand, ScheduleCreate,
    CommandResponse, DeviceConfigResponse, DeviceConfigUpdate, ScheduleResponse
)
from auth_verify import require_role, require_technician, require_viewer

logger = logging.getLogger(__name__)

app = FastAPI(
    title="cuaLot — Device Control Service",
    description="Điều khiển relay và lên lịch tự động qua MQTT",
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

security    = HTTPBearer()
controller  = MQTTController()
scheduler   = RelayScheduler(controller)
db          = ControlDB()
automation  = AutomationEngine(controller, db)


@app.on_event("startup")
async def startup():
    await db.connect()
    await controller.connect()
    await scheduler.start(db)
    await automation.start()
    print("[Control] Startup OK — MQTT connected, scheduler started")


@app.on_event("shutdown")
async def shutdown():
    automation.stop()
    scheduler.stop()
    await controller.disconnect()
    await db.close()


@app.get("/health")
async def health():
    return {
        "status":   "ok",
        "service":  "device-control-service",
        "mqtt":     controller.is_connected,
    }


# ==============================================================
# Relay Control
# ==============================================================

@app.post("/api/v1/control/{device_id}/relay", response_model=CommandResponse)
async def control_relay(
    device_id: str,
    body: RelayCommand,
    request: Request,
    credentials: HTTPAuthorizationCredentials = Depends(security),
):
    """
    Bật/tắt relay — chỉ admin và technician
    Ghi audit_log với thông tin user
    """
    payload = require_role(credentials.credentials, ["admin", "technician"])
    user_id = payload.get("sub")

    # Publish MQTT
    try:
        command_id = await controller.send_relay(
            device_id=device_id,
            channel=body.channel,
            state=body.state,
            track_ack=True,
        )
    except Exception as e:
        logger.warning(
            "[Control] Không publish được relay %s channel=%s state=%s: %s",
            device_id,
            body.channel,
            body.state,
            e,
        )
        raise HTTPException(
            status_code=503,
            detail="Không kết nối được MQTT broker, chưa gửi lệnh relay.",
        ) from e
    await automation.handle_manual_relay_override(
        device_id=device_id,
        channel=body.channel,
        state=body.state,
        command_id=command_id,
    )

    # Ghi audit log
    await db.save_audit(
        user_id=user_id,
        action=f"relay.{body.state}",
        detail={
            "device_id": device_id,
            "channel":   body.channel,
            "state":     body.state,
            "duration":  body.duration_sec,
            "command_id": command_id,
        },
        ip=str(request.client.host),
    )

    # Nếu có duration → lên lịch tắt tự động sau N giây
    if body.duration_sec and body.state == "on":
        asyncio.create_task(
            controller.auto_off(device_id, body.channel, body.duration_sec)
        )

    device_ack = await controller.wait_for_ack(command_id)
    return CommandResponse(
        queued=True,
        command_id=command_id,
        acknowledged=bool(device_ack and device_ack.get("ok")),
        device_ack=device_ack,
    )


# ==============================================================
# Device Config
# ==============================================================

@app.get("/api/v1/control/{device_id}/config", response_model=DeviceConfigResponse)
async def get_device_config(
    device_id: str,
    user: dict = Depends(require_viewer),
):
    """Lấy tên thiết bị, vị trí, tên relay và rule tự động."""
    return await db.get_device_config(device_id)


@app.put("/api/v1/control/{device_id}/config", response_model=DeviceConfigResponse)
async def update_device_config(
    device_id: str,
    body: DeviceConfigUpdate,
    user: dict = Depends(require_technician),
):
    """Cập nhật cấu hình thiết bị — admin hoặc technician."""
    config = await db.upsert_device_config(device_id, body)
    automation.invalidate(device_id)
    try:
        await controller.send_device_config(
            device_id,
            {
                "device_id": device_id,
                "mqtt_config": config.get("mqtt_config", {}),
            },
        )
    except Exception as e:
        print(f"[Control] Không publish được runtime config cho {device_id}: {e}")
    return config


@app.post("/api/v1/control/{device_id}/ir", response_model=CommandResponse)
async def control_ir(
    device_id: str,
    body: IRCommand,
    request: Request,
    credentials: HTTPAuthorizationCredentials = Depends(security),
):
    """Điều chỉnh độ sáng IR LED — chỉ admin và technician"""
    payload = require_role(credentials.credentials, ["admin", "technician"])
    user_id = payload.get("sub")

    command_id = await controller.send_ir(device_id, body.brightness)

    await db.save_audit(
        user_id=user_id,
        action="ir.brightness",
        detail={"device_id": device_id, "brightness": body.brightness},
        ip=str(request.client.host),
    )

    return CommandResponse(queued=True, command_id=command_id)


@app.post("/api/v1/control/{device_id}/camera", response_model=CommandResponse)
async def control_camera(
    device_id: str,
    body: CameraCommand,
    request: Request,
    credentials: HTTPAuthorizationCredentials = Depends(security),
):
    """Điều khiển chụp ảnh/cấu hình camera — chỉ admin"""
    payload = require_role(credentials.credentials, ["admin"])
    user_id = payload.get("sub")

    command_payload = body.model_dump()
    command_id = await controller.send_camera(device_id, command_payload)

    await db.save_audit(
        user_id=user_id,
        action="camera.control",
        detail={
            "device_id": device_id,
            **{k: v for k, v in command_payload.items() if v is not None},
            "command_id": command_id,
        },
        ip=str(request.client.host),
    )

    return CommandResponse(queued=True, command_id=command_id)


# ==============================================================
# Schedule Management
# ==============================================================

@app.get("/api/v1/control/{device_id}/schedule", response_model=list[ScheduleResponse])
async def get_schedules(
    device_id: str,
    credentials: HTTPAuthorizationCredentials = Depends(security),
):
    """Xem lịch tự động của device — admin"""
    require_role(credentials.credentials, ["admin"])
    schedules = await db.list_schedules(device_id)
    return schedules


@app.post("/api/v1/control/{device_id}/schedule", response_model=CommandResponse)
async def create_schedule(
    device_id: str,
    body: ScheduleCreate,
    credentials: HTTPAuthorizationCredentials = Depends(security),
):
    """Tạo lịch tự động bật/tắt relay — admin"""
    payload = require_role(credentials.credentials, ["admin"])
    user_id = payload.get("sub")

    schedule_id = await db.create_schedule(device_id, body, user_id)
    # Reload scheduler
    await scheduler.reload(db)

    return CommandResponse(queued=True, command_id=schedule_id)


@app.delete("/api/v1/control/{device_id}/schedule/{schedule_id}")
async def delete_schedule(
    device_id: str,
    schedule_id: str,
    credentials: HTTPAuthorizationCredentials = Depends(security),
):
    """Xóa lịch — admin"""
    require_role(credentials.credentials, ["admin"])
    await db.delete_schedule(schedule_id)
    await scheduler.reload(db)
    return {"deleted": True}


# ==============================================================
# History
# ==============================================================

@app.get("/api/v1/control/history")
async def get_history(
    device_id: str = Query(None),
    from_time: str = Query(None, alias="from"),
    to_time:   str = Query(None, alias="to"),
    limit:     int = Query(100, le=500),
    credentials: HTTPAuthorizationCredentials = Depends(security),
):
    """Lịch sử điều khiển thiết bị"""
    require_role(credentials.credentials, ["admin", "technician"])
    history = await db.list_history(device_id, from_time, to_time, limit)
    return {"history": history}
