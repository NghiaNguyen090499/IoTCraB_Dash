"""
@nhom      : cuaLot-system / Vision Service
@chucnang  : FastAPI Vision Service — nhận ảnh MQTT, YOLOv8 inference, lưu MinIO + PostgreSQL
             Pipeline:
             1. Subscribe MQTT cuaLot/+/camera/image (binary JPEG)
             2. Decode JPEG → numpy array
             3. YOLOv8 inference (molting / normal)
             4. Lưu ảnh vào MinIO
             5. Lưu metadata vào PostgreSQL (detection_events)
             6. Nếu molting → publish MQTT alert
@lienquan  : services/vision/detector.py, services/vision/storage.py
@alias     : vision, yolov8, detection, camera, inference
"""

import os
import asyncio
import secrets as token_secrets
import json
from datetime import datetime
from fastapi import FastAPI, HTTPException, Depends, Query, Request, Header, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from starlette.responses import StreamingResponse
from auth_verify import require_viewer, require_technician, require_admin

from detector import CrabDetector
from storage import MinIOStorage
from db import VisionDB
from mqtt_handler import start_vision_mqtt
from schemas import DetectionEventResponse, ConfirmRequest, VisionStats
from alert_publisher import publish_molting_alert, should_alert_molting

app = FastAPI(
    title="cuaLot — Vision Service",
    description="Phát hiện cua lột từ ảnh MQTT bằng YOLOv8",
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

# Singleton instances
detector = CrabDetector()
storage  = MinIOStorage()
db       = VisionDB()


def _device_upload_token() -> str:
    return os.getenv("VISION_UPLOAD_TOKEN", "").strip()


def _max_upload_bytes() -> int:
    try:
        return int(os.getenv("VISION_MAX_UPLOAD_BYTES", str(2 * 1024 * 1024)))
    except ValueError:
        return 2 * 1024 * 1024


def _normalize_detection_result(value: str | None) -> str | None:
    if not value:
        return None

    normalized = value.strip().lower().replace("_", "-")
    if normalized in {"molting", "molting-crab", "molted", "molted-crab"}:
        return "molting"
    if normalized in {"normal", "normal-crab"}:
        return "normal"
    if normalized in {"uncertain", "unknown", "none"}:
        return "uncertain"
    return None


def _normalize_confidence(value: str | float | int | None) -> float | None:
    if value is None or value == "":
        return None

    try:
        confidence = float(value)
    except (TypeError, ValueError):
        return None

    if confidence > 1.0 and confidence <= 100.0:
        confidence = confidence / 100.0

    if confidence < 0.0 or confidence > 1.0:
        return None
    return confidence


def _parse_bbox(value: str | None) -> dict | None:
    if not value:
        return None
    try:
        bbox = json.loads(value)
    except json.JSONDecodeError:
        return None
    return bbox if isinstance(bbox, dict) else None


def _client_detection_from_request(
    request: Request,
    result_header: str | None,
    confidence_header: str | None,
    class_header: str | None,
    bbox_header: str | None,
) -> dict | None:
    params = request.query_params
    result = _normalize_detection_result(
        result_header
        or params.get("result")
        or params.get("state")
        or class_header
        or params.get("class")
        or params.get("class_name")
    )
    confidence = _normalize_confidence(
        confidence_header
        or params.get("confidence")
        or params.get("conf")
    )

    if result is None or confidence is None:
        return None

    return {
        "result": result,
        "confidence": confidence,
        "bbox": _parse_bbox(bbox_header or params.get("bbox")),
        "source": "client",
    }


def _process_jpeg_upload(device_id: str, jpeg_bytes: bytes, client_detection: dict | None = None) -> dict:
    detection = client_detection or detector.detect(jpeg_bytes)
    urls = storage.upload_image(device_id, jpeg_bytes)
    return {
        "image_url": urls["image_url"],
        "thumbnail_url": urls["thumbnail_url"],
        "result": detection.get("result", "uncertain"),
        "confidence": float(detection.get("confidence", 0.0) or 0.0),
        "bbox": detection.get("bbox"),
        "detected_at": datetime.utcnow(),
        "source": detection.get("source", "server"),
    }


def _sign_event_urls(event: dict | None) -> dict | None:
    if not event:
        return event
    event = dict(event)
    event["image_url"] = storage.signed_url_from_value(event.get("image_url"))
    event["thumbnail_url"] = storage.signed_url_from_value(event.get("thumbnail_url"))
    return event


@app.on_event("startup")
async def startup():
    """Khởi tạo model, MinIO, DB và bắt đầu MQTT listener"""
    await detector.load_model()
    await storage.connect()
    await db.connect()
    asyncio.create_task(start_vision_mqtt(detector, storage, db))
    print("[Vision] Startup OK — model loaded, MQTT listener started")


@app.on_event("shutdown")
async def shutdown():
    await db.close()


@app.get("/health")
async def health():
    return {
        "status":       "ok",
        "service":      "vision-service",
        "model_loaded": detector.is_loaded,
    }


@app.get("/api/v1/vision/health")
async def vision_health():
    return await health()


# ==============================================================
# REST API
# ==============================================================

@app.get("/api/v1/vision/events", response_model=list[DetectionEventResponse])
async def list_events(
    device_id: str = Query(None),
    from_time: str = Query(None, alias="from"),
    to_time:   str = Query(None, alias="to"),
    result:    str = Query(None, description="molting | normal | uncertain"),
    limit:     int = Query(50, le=200),
    user: dict = Depends(require_viewer)
):
    """Danh sách sự kiện phát hiện, filter theo device/thời gian/kết quả"""
    events = await db.list_events(
        device_id=device_id,
        from_time=from_time,
        to_time=to_time,
        result=result,
        limit=limit,
    )
    return [_sign_event_urls(event) for event in events]


@app.get("/api/v1/vision/events/{event_id}", response_model=DetectionEventResponse)
async def get_event(event_id: str, user: dict = Depends(require_viewer)):
    """Chi tiết một sự kiện phát hiện — yêu cầu đăng nhập"""
    event = await db.get_event(event_id)
    if not event:
        raise HTTPException(status_code=404, detail="Event không tìm thấy")
    return _sign_event_urls(event)


@app.delete("/api/v1/vision/events/{event_id}")
async def delete_event(event_id: str, user: dict = Depends(require_admin)):
    """Xóa một sự kiện phát hiện cùng ảnh gốc/thumbnail — chỉ admin."""
    event = await db.get_event(event_id)
    if not event:
        raise HTTPException(status_code=404, detail="Event không tìm thấy")

    try:
        deleted_objects = storage.delete_image_set(
            event.get("image_url"),
            event.get("thumbnail_url"),
        )
    except Exception:
        raise HTTPException(status_code=500, detail="Không xoá được file ảnh trong storage")

    await db.delete_event(event_id)
    return {
        "deleted": True,
        "event_id": event_id,
        "deleted_objects": deleted_objects,
    }


@app.get("/api/v1/vision/images/{object_name:path}")
async def get_image(
    object_name: str,
    expires: int | None = Query(None),
    token: str | None = Query(None),
):
    """
    Stream ảnh từ MinIO qua API gateway.
    Dùng cho thẻ <img>, nên endpoint này không dùng Authorization header.
    """
    object_key = storage.object_name_from_url(object_name)
    if not storage.verify_signature(object_key, expires, token):
        raise HTTPException(status_code=401, detail="Image URL không hợp lệ hoặc đã hết hạn")

    try:
        response = storage.get_object(object_key)
    except Exception:
        raise HTTPException(status_code=404, detail="Image không tìm thấy")

    def iter_object():
        try:
            for chunk in response.stream(64 * 1024):
                yield chunk
        finally:
            response.close()
            response.release_conn()

    headers = {
        "Cache-Control": "public, max-age=86400",
        "X-Content-Type-Options": "nosniff",
    }
    return StreamingResponse(iter_object(), media_type="image/jpeg", headers=headers)


@app.post("/api/v1/vision/upload/{device_id}")
async def upload_image(
    device_id: str,
    request: Request,
    x_device_token: str | None = Header(default=None, alias="X-Device-Token"),
    x_detection_result: str | None = Header(default=None, alias="X-Detection-Result"),
    x_detection_confidence: str | None = Header(default=None, alias="X-Detection-Confidence"),
    x_detection_class: str | None = Header(default=None, alias="X-Detection-Class"),
    x_detection_bbox: str | None = Header(default=None, alias="X-Detection-Bbox"),
):
    expected_token = _device_upload_token()
    if not expected_token:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Vision upload token chưa được cấu hình",
        )
    if not x_device_token or not token_secrets.compare_digest(x_device_token, expected_token):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Device token không hợp lệ",
        )

    max_bytes = _max_upload_bytes()
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            if int(content_length) > max_bytes:
                raise HTTPException(
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    detail=f"Ảnh vượt quá giới hạn {max_bytes} bytes",
                )
        except ValueError:
            pass

    jpeg_bytes = await request.body()
    size = len(jpeg_bytes)
    if size > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Ảnh vượt quá giới hạn {max_bytes} bytes",
        )
    if size < 2 or not jpeg_bytes.startswith(b"\xff\xd8"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Payload không phải JPEG hợp lệ",
        )

    client_detection = _client_detection_from_request(
        request,
        result_header=x_detection_result,
        confidence_header=x_detection_confidence,
        class_header=x_detection_class,
        bbox_header=x_detection_bbox,
    )

    loop = asyncio.get_running_loop()
    processed = await loop.run_in_executor(None, _process_jpeg_upload, device_id, jpeg_bytes, client_detection)
    event_id = await db.save_event(
        device_id=device_id,
        image_url=processed["image_url"],
        thumbnail_url=processed["thumbnail_url"],
        result=processed["result"],
        confidence=processed["confidence"],
        bbox=processed["bbox"],
        detected_at=processed["detected_at"],
    )

    if should_alert_molting(processed):
        try:
            await asyncio.wait_for(
                publish_molting_alert(device_id, event_id, processed),
                timeout=5,
            )
        except Exception as e:
            print(f"[Vision] Không publish được molting alert: {e}")

    return {
        "ok": True,
        "event_id": event_id,
        "device_id": device_id,
        "bytes": size,
        "result": processed["result"],
        "confidence": processed["confidence"],
        "source": processed["source"],
    }


@app.post("/api/v1/vision/events/{event_id}/confirm")
async def confirm_event(
    event_id: str,
    body: ConfirmRequest,
    credentials: HTTPAuthorizationCredentials = Depends(security),
):
    """
    Kỹ thuật viên xác nhận / phủ nhận kết quả phát hiện
    Chỉ technician và admin được thực hiện
    """
    from auth_verify import require_role
    payload = require_role(credentials.credentials, ["admin", "technician"])
    user_id = payload.get("sub")

    await db.confirm_event(event_id, body.confirmed, user_id)
    return {"updated": True, "event_id": event_id}


@app.get("/api/v1/vision/stats", response_model=VisionStats)
async def get_stats(
    device_id: str = Query(None),
    date:      str = Query(None, description="YYYY-MM-DD"),
    user: dict = Depends(require_viewer)
):
    """Thống kê phát hiện theo ngày"""
    stats = await db.get_stats(device_id=device_id, date=date)
    return stats
