"""
@nhom      : cuaLot-system / Vision Service
@chucnang  : MinIO storage client — lưu ảnh camera và thumbnail
             - Upload JPEG lên bucket camera-images
             - Tạo thumbnail 320x240 bằng OpenCV
             - Tạo presigned URL để client xem trực tiếp
@input     : jpeg_bytes (bytes), device_id (str), timestamp (str)
@output    : dict — {image_url, thumbnail_url}
@lienquan  : services/vision/main.py, services/vision/mqtt_handler.py
@alias     : minio, storage, s3, image, upload
"""

import os
import io
import logging
import uuid
import base64
import hashlib
import hmac
import time
from datetime import datetime
from urllib.parse import quote, unquote, urlparse
import numpy as np
import cv2
from minio import Minio
from minio.error import S3Error

logger = logging.getLogger(__name__)

MINIO_ENDPOINT = os.getenv("MINIO_ENDPOINT", "minio:9000")
MINIO_USER     = os.getenv("MINIO_USER", "minioadmin")
MINIO_PASS     = os.getenv("MINIO_PASS", "minioadmin")
MINIO_BUCKET   = os.getenv("MINIO_BUCKET", "camera-images")
MINIO_SECURE   = os.getenv("MINIO_SECURE", "false").lower() == "true"
PUBLIC_IMAGE_BASE_PATH = os.getenv("PUBLIC_IMAGE_BASE_PATH", "/api/v1/vision/images")
IMAGE_URL_SIGNING_KEY = os.getenv("IMAGE_URL_SIGNING_KEY") or os.getenv("JWT_SECRET_KEY", "")
IMAGE_URL_TTL_SECONDS = int(os.getenv("IMAGE_URL_TTL_SECONDS", str(7 * 24 * 60 * 60)))

THUMB_WIDTH  = 320
THUMB_HEIGHT = 240


class MinIOStorage:
    """Async-compatible MinIO client wrapper"""

    def __init__(self):
        self._client = None

    async def connect(self):
        """Kết nối MinIO và tạo bucket nếu chưa có"""
        self._client = Minio(
            MINIO_ENDPOINT,
            access_key=MINIO_USER,
            secret_key=MINIO_PASS,
            secure=MINIO_SECURE,
        )

        # Tạo bucket nếu chưa tồn tại
        if not self._client.bucket_exists(MINIO_BUCKET):
            self._client.make_bucket(MINIO_BUCKET)
            logger.info(f"[MinIO] Tạo bucket: {MINIO_BUCKET}")

        # Ảnh được stream qua API signed URL; bucket không cần public-read.
        try:
            self._client.delete_bucket_policy(MINIO_BUCKET)
        except S3Error as e:
            if e.code not in {"NoSuchBucketPolicy", "NoSuchBucket", "NoSuchPolicy"}:
                raise
        logger.info(f"[MinIO] Kết nối OK — endpoint: {MINIO_ENDPOINT}")

    def _make_thumbnail(self, jpeg_bytes: bytes) -> bytes:
        """Tạo thumbnail 320x240 từ ảnh gốc"""
        nparr = np.frombuffer(jpeg_bytes, np.uint8)
        img   = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        if img is None:
            return jpeg_bytes

        thumb = cv2.resize(img, (THUMB_WIDTH, THUMB_HEIGHT))
        _, encoded = cv2.imencode(".jpg", thumb, [cv2.IMWRITE_JPEG_QUALITY, 60])
        return encoded.tobytes()

    def _signature(self, object_name: str, expires: int) -> str:
        payload = f"{object_name}:{expires}".encode("utf-8")
        digest = hmac.new(IMAGE_URL_SIGNING_KEY.encode("utf-8"), payload, hashlib.sha256).digest()
        return base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")

    def verify_signature(self, object_name: str, expires: int | None, token: str | None) -> bool:
        """Kiểm tra URL ảnh có chữ ký hợp lệ và chưa hết hạn."""
        if not IMAGE_URL_SIGNING_KEY or not expires or not token:
            return False
        if int(expires) < int(time.time()):
            return False
        expected = self._signature(object_name, int(expires))
        return hmac.compare_digest(expected, token)

    def public_url(self, object_name: str, signed: bool = True) -> str:
        """URL qua API gateway; signed URL để thẻ <img> không cần Authorization header."""
        encoded = quote(object_name, safe="/")
        url = f"{PUBLIC_IMAGE_BASE_PATH}/{encoded}"
        if not signed:
            return url
        expires = int(time.time()) + IMAGE_URL_TTL_SECONDS
        return f"{url}?expires={expires}&token={self._signature(object_name, expires)}"

    def signed_url_from_value(self, value: str | None) -> str | None:
        if not value:
            return value
        return self.public_url(self.object_name_from_url(value), signed=True)

    def object_name_from_url(self, value: str) -> str:
        """Hỗ trợ cả URL API hiện tại và URL MinIO cũ đã lưu trong DB."""
        parsed_path = urlparse(value).path if "://" in value else value
        marker = f"/{MINIO_BUCKET}/"
        if marker in parsed_path:
            return unquote(parsed_path.split(marker, 1)[1])

        prefix = f"{PUBLIC_IMAGE_BASE_PATH.rstrip('/')}/"
        if parsed_path.startswith(prefix):
            return unquote(parsed_path[len(prefix):])

        return unquote(parsed_path.lstrip("/"))

    def get_object(self, object_name: str):
        return self._client.get_object(MINIO_BUCKET, object_name)

    def delete_object(self, object_name: str | None) -> bool:
        """Xóa một object trong MinIO; object không tồn tại được xem như đã xóa."""
        if not object_name:
            return False

        try:
            self._client.remove_object(MINIO_BUCKET, self.object_name_from_url(object_name))
            return True
        except S3Error as e:
            if e.code in {"NoSuchKey", "NoSuchBucket", "NoSuchObject"}:
                logger.warning(f"[MinIO] Object không tồn tại khi xóa: {object_name}")
                return False
            logger.error(f"[MinIO] Xóa object lỗi: {object_name}: {e}")
            raise

    def delete_image_set(self, image_url: str | None, thumbnail_url: str | None) -> int:
        """Xóa ảnh gốc và thumbnail liên quan tới một detection event."""
        deleted = 0
        seen = set()
        for value in (image_url, thumbnail_url):
            if not value:
                continue
            object_name = self.object_name_from_url(value)
            if object_name in seen:
                continue
            seen.add(object_name)
            if self.delete_object(object_name):
                deleted += 1
        return deleted

    def upload_image(self, device_id: str, jpeg_bytes: bytes) -> dict:
        """
        Upload ảnh gốc + thumbnail lên MinIO
        @input  device_id (str)    — ID thiết bị
        @input  jpeg_bytes (bytes) — dữ liệu JPEG
        @output dict — {image_url, thumbnail_url, object_name}
        """
        ts          = datetime.utcnow().strftime("%Y%m%d_%H%M%S")
        uid         = str(uuid.uuid4())[:8]
        base_name   = f"{device_id}/{ts}_{uid}"
        img_name    = f"{base_name}.jpg"
        thumb_name  = f"{base_name}_thumb.jpg"

        # Upload ảnh gốc
        self._client.put_object(
            MINIO_BUCKET,
            img_name,
            io.BytesIO(jpeg_bytes),
            length=len(jpeg_bytes),
            content_type="image/jpeg",
        )

        # Tạo và upload thumbnail
        thumb_bytes = self._make_thumbnail(jpeg_bytes)
        self._client.put_object(
            MINIO_BUCKET,
            thumb_name,
            io.BytesIO(thumb_bytes),
            length=len(thumb_bytes),
            content_type="image/jpeg",
        )

        logger.info(f"[MinIO] Upload OK — {img_name} ({len(jpeg_bytes)} bytes)")
        return {
            "image_url":     self.public_url(img_name, signed=False),
            "thumbnail_url": self.public_url(thumb_name, signed=False),
            "object_name":   img_name,
        }
