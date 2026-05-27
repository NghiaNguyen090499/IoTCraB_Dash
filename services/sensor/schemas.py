"""
@nhom      : cuaLot-system / Sensor Service
@chucnang  : Pydantic schemas cho Sensor Service
@lienquan  : services/sensor/main.py
@alias     : schemas, pydantic, sensor, threshold
"""

from typing import Optional
from pydantic import BaseModel, ConfigDict, Field


class SensorLatest(BaseModel):
    device_id:  str
    temp_air:   Optional[float] = None
    humidity:   Optional[float] = None
    temp_water: Optional[float] = None
    water_level_raw: Optional[float] = None
    water_level_percent: Optional[float] = None
    ts:         str


class SensorHistory(BaseModel):
    ts:         str
    temp_air:   Optional[float] = None
    humidity:   Optional[float] = None
    temp_water: Optional[float] = None
    water_level_raw: Optional[float] = None
    water_level_percent: Optional[float] = None


class ThresholdUpdate(BaseModel):
    device_id:      str
    min_temp_water: Optional[float] = 20.0
    max_temp_water: Optional[float] = 35.0
    min_humidity:   Optional[float] = 50.0
    max_humidity:   Optional[float] = 95.0
    alert_email:    Optional[str]   = None


class PushSubscriptionKeys(BaseModel):
    p256dh: str
    auth:   str


class PushSubscriptionCreate(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    endpoint: str
    keys:     PushSubscriptionKeys
    expiration_time: Optional[int] = Field(default=None, alias="expirationTime")


class PushSubscriptionDelete(BaseModel):
    endpoint: str


class VapidPublicKeyResponse(BaseModel):
    public_key: str


class PushTestRequest(BaseModel):
    title: Optional[str] = "cuaLot IoT"
    body:  Optional[str] = "Thông báo thử nghiệm từ hệ thống cảnh báo"
