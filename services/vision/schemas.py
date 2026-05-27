"""
@nhom      : cuaLot-system / Vision Service
@chucnang  : Pydantic schemas cho Vision Service
@lienquan  : services/vision/main.py
@alias     : schemas, pydantic, detection, vision
"""

from typing import Optional
from datetime import datetime
from pydantic import BaseModel


class DetectionEventResponse(BaseModel):
    id:            str
    device_id:     str
    image_url:     str
    thumbnail_url: Optional[str] = None
    detected_at:   datetime
    result:        Optional[str] = None
    confidence:    Optional[float] = None
    bbox:          Optional[dict] = None
    is_confirmed:  Optional[bool] = None
    confirmed_at:  Optional[datetime] = None

    class Config:
        from_attributes = True


class ConfirmRequest(BaseModel):
    confirmed: bool


class VisionStats(BaseModel):
    total_detections: int = 0
    molting_count:    int = 0
    normal_count:     int = 0
    uncertain_count:  int = 0
