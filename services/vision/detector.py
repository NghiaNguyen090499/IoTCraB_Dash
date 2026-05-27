"""
@nhom      : cuaLot-system / Vision Service
@chucnang  : YOLOv8 inference wrapper cho phát hiện cua lột
             - Load model ONNX (nhanh hơn .pt trên CPU)
             - Preprocess: resize 640x640, normalize
             - Inference + NMS
             - Post-process: lấy class + confidence + bbox
             - Fallback: OpenCV heuristic nếu chưa có model
@input     : jpeg_bytes (bytes) — dữ liệu ảnh JPEG
@output    : dict — {result, confidence, bbox, class_name}
@lienquan  : services/vision/main.py, services/vision/mqtt_handler.py
@alias     : yolov8, detector, inference, opencv, model
"""

import os
import io
import logging
import numpy as np
import cv2
from typing import Optional

logger = logging.getLogger(__name__)

MODEL_PATH          = os.getenv("MODEL_PATH", "/app/models/cua_lot_detection.onnx")
CONFIDENCE_THRESHOLD = float(os.getenv("CONFIDENCE_THRESHOLD", 0.6))
INPUT_SIZE           = 640  # YOLOv8 input size

# Class mapping
CLASS_NAMES = {0: "normal", 1: "molting"}


class CrabDetector:
    """
    YOLOv8 cua lột detector
    Tự động fallback sang OpenCV heuristic nếu model chưa có
    """

    def __init__(self):
        self._model    = None
        self.is_loaded = False
        self._use_fallback = False

    async def load_model(self):
        """
        Load YOLOv8 ONNX model
        Nếu file không tồn tại → dùng OpenCV fallback
        """
        if not os.path.exists(MODEL_PATH):
            logger.warning(f"[Vision] Model không tìm thấy: {MODEL_PATH}")
            logger.warning("[Vision] Dùng OpenCV heuristic fallback")
            self._use_fallback = True
            self.is_loaded = True
            return

        try:
            # Dùng ultralytics YOLO nếu có GPU
            # Hoặc cv2.dnn.readNetFromONNX cho CPU inference
            self._model = cv2.dnn.readNetFromONNX(MODEL_PATH)
            self._model.setPreferableBackend(cv2.dnn.DNN_BACKEND_OPENCV)
            self._model.setPreferableTarget(cv2.dnn.DNN_TARGET_CPU)
            self.is_loaded = True
            logger.info(f"[Vision] Model ONNX loaded: {MODEL_PATH}")
        except Exception as e:
            logger.error(f"[Vision] Lỗi load model: {e} — dùng fallback")
            self._use_fallback = True
            self.is_loaded = True

    def detect(self, jpeg_bytes: bytes) -> dict:
        """
        Phát hiện cua lột trong ảnh JPEG
        @input  jpeg_bytes (bytes) — dữ liệu ảnh
        @output dict — {result, confidence, bbox, raw_detections}
        """
        # Decode JPEG → numpy array BGR
        nparr = np.frombuffer(jpeg_bytes, np.uint8)
        img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)

        if img is None:
            logger.warning("[Vision] Không decode được JPEG")
            return {"result": "uncertain", "confidence": 0.0, "bbox": None}

        if self._use_fallback:
            return self._opencv_fallback(img)

        return self._yolo_inference(img)

    def _yolo_inference(self, img: np.ndarray) -> dict:
        """
        YOLOv8 ONNX inference
        1. Preprocess: resize + normalize
        2. Forward pass
        3. Post-process: NMS + threshold
        """
        h, w = img.shape[:2]

        # Preprocess: resize về 640x640, normalize 0-1
        blob = cv2.dnn.blobFromImage(
            img,
            scalefactor=1.0 / 255.0,
            size=(INPUT_SIZE, INPUT_SIZE),
            mean=(0, 0, 0),
            swapRB=True,
            crop=False,
        )

        self._model.setInput(blob)
        outputs = self._model.forward()

        # YOLOv8 output shape: [1, 5+num_classes, num_anchors]
        # Với 2 class: [1, 7, 8400]
        predictions = outputs[0].T  # [8400, 7]

        best_conf   = 0.0
        best_class  = 0
        best_bbox   = None

        for pred in predictions:
            x, y, pw, ph = pred[:4]
            class_scores = pred[4:]
            class_id = int(np.argmax(class_scores))
            confidence = float(class_scores[class_id])

            if confidence > CONFIDENCE_THRESHOLD and confidence > best_conf:
                best_conf  = confidence
                best_class = class_id
                # Convert từ normalized coords về pixel coords
                best_bbox = {
                    "x": float((x - pw / 2) * w / INPUT_SIZE),
                    "y": float((y - ph / 2) * h / INPUT_SIZE),
                    "w": float(pw * w / INPUT_SIZE),
                    "h": float(ph * h / INPUT_SIZE),
                }

        if best_conf < CONFIDENCE_THRESHOLD:
            result = "normal"
        else:
            result = CLASS_NAMES.get(best_class, "uncertain")

        logger.info(f"[Vision] Kết quả: {result} (conf: {best_conf:.2f})")
        return {
            "result":     result,
            "confidence": best_conf,
            "bbox":       best_bbox,
        }

    def _opencv_fallback(self, img: np.ndarray) -> dict:
        """
        OpenCV heuristic fallback — dùng khi chưa có YOLOv8 model
        Phát hiện dựa trên màu sắc: cua lột thường sáng/trắng hơn cua thường
        Đây là placeholder — cần train model thực để chính xác
        """
        logger.debug("[Vision] Dùng OpenCV fallback heuristic")

        # Convert sang HSV để phân tích màu
        hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)

        # Cua lột có màu sáng, trắng đục → saturation thấp, value cao
        # Mask: S < 50, V > 180
        low_sat_mask = cv2.inRange(hsv, (0, 0, 180), (180, 50, 255))

        # Tính tỷ lệ pixel "sáng" so với tổng
        total_pixels   = img.shape[0] * img.shape[1]
        bright_pixels  = cv2.countNonZero(low_sat_mask)
        bright_ratio   = bright_pixels / total_pixels

        # Threshold thực nghiệm: > 15% pixel sáng → có thể đang lột
        if bright_ratio > 0.15:
            confidence = min(bright_ratio * 3, 0.75)  # Clamp ở 0.75
            result = "molting"
        else:
            confidence = max(1.0 - bright_ratio * 5, 0.5)
            result = "normal"

        logger.info(f"[Vision] Fallback: {result} (bright_ratio={bright_ratio:.3f})")
        return {
            "result":     result,
            "confidence": round(confidence, 3),
            "bbox":       None,
        }
