"""
@nhom      : cuaLot-system / Device Control Service
@chucnang  : Pydantic schemas cho Device Control Service
@lienquan  : services/device-control/main.py
@alias     : schemas, pydantic, relay, schedule
"""

from typing import Literal, Optional
from pydantic import BaseModel, Field, field_validator, model_validator


class RelayCommand(BaseModel):
    channel:      int
    state:        str        # "on" | "off"
    duration_sec: Optional[int] = None  # Tự động tắt sau N giây

    @field_validator("channel")
    @classmethod
    def validate_channel(cls, v):
        if v not in [1, 2, 3, 4]:
            raise ValueError("channel phải là 1, 2, 3 hoặc 4")
        return v

    @field_validator("state")
    @classmethod
    def validate_state(cls, v):
        if v not in ["on", "off"]:
            raise ValueError("state phải là 'on' hoặc 'off'")
        return v


class IRCommand(BaseModel):
    brightness: int

    @field_validator("brightness")
    @classmethod
    def validate_brightness(cls, v):
        if not 0 <= v <= 100:
            raise ValueError("brightness phải trong khoảng 0-100")
        return v


class CameraCommand(BaseModel):
    enabled: Optional[bool] = None
    capture_now: bool = False
    interval_sec: Optional[int] = None
    framesize: Optional[str] = None
    quality: Optional[int] = None

    @field_validator("interval_sec")
    @classmethod
    def validate_interval(cls, v):
        if v is not None and not 5 <= v <= 3600:
            raise ValueError("interval_sec phải trong khoảng 5-3600 giây")
        return v

    @field_validator("framesize")
    @classmethod
    def validate_framesize(cls, v):
        allowed = ["QQVGA", "QVGA", "CIF", "VGA", "SVGA", "XGA"]
        if v is not None and v not in allowed:
            raise ValueError(f"framesize phải là một trong: {', '.join(allowed)}")
        return v

    @field_validator("quality")
    @classmethod
    def validate_quality(cls, v):
        if v is not None and not 4 <= v <= 63:
            raise ValueError("quality phải trong khoảng 4-63")
        return v


class ScheduleCreate(BaseModel):
    channel:      int
    channel_name: Optional[str] = None
    cron_on:      str    # Cron expression: "0 18 * * *"
    cron_off:     str


class CommandResponse(BaseModel):
    queued:     bool
    command_id: str
    acknowledged: Optional[bool] = None
    device_ack: Optional[dict] = None


class ScheduleResponse(BaseModel):
    id:           str
    device_id:    str
    channel:      int
    channel_name: Optional[str] = None
    cron_on:      str
    cron_off:     str
    enabled:      bool

    class Config:
        from_attributes = True


class RelayChannelConfig(BaseModel):
    id: int
    name: str = Field(min_length=1, max_length=100)
    description: Optional[str] = Field(default=None, max_length=255)

    @field_validator("id")
    @classmethod
    def validate_id(cls, v):
        if v not in [1, 2, 3, 4]:
            raise ValueError("id relay phải là 1, 2, 3 hoặc 4")
        return v


class WaterFillRule(BaseModel):
    enabled: bool = False
    channel: int = 1
    start_below: float = Field(default=20.0, ge=0, le=100)
    stop_at_or_above: float = Field(default=80.0, ge=0, le=100)

    @field_validator("channel")
    @classmethod
    def validate_channel(cls, v):
        if v not in [1, 2, 3, 4]:
            raise ValueError("channel phải là 1, 2, 3 hoặc 4")
        return v

    @model_validator(mode="after")
    def validate_hysteresis(self):
        if self.stop_at_or_above <= self.start_below:
            raise ValueError("Ngưỡng tắt bơm phải lớn hơn ngưỡng bật bơm")
        return self


class CoolingFanRule(BaseModel):
    enabled: bool = False
    channel: int = 2
    metric: Literal["temp_air", "temp_water"] = "temp_air"
    start_above: float = Field(default=35.0, ge=-20, le=80)
    stop_at_or_below: float = Field(default=32.0, ge=-20, le=80)

    @field_validator("channel")
    @classmethod
    def validate_channel(cls, v):
        if v not in [1, 2, 3, 4]:
            raise ValueError("channel phải là 1, 2, 3 hoặc 4")
        return v

    @model_validator(mode="after")
    def validate_hysteresis(self):
        if self.stop_at_or_below >= self.start_above:
            raise ValueError("Ngưỡng tắt quạt phải nhỏ hơn ngưỡng bật quạt")
        return self


class AutomationRules(BaseModel):
    water_fill: WaterFillRule = Field(default_factory=WaterFillRule)
    cooling_fan: CoolingFanRule = Field(default_factory=CoolingFanRule)

    @model_validator(mode="after")
    def validate_channel_conflict(self):
        if (
            self.water_fill.enabled
            and self.cooling_fan.enabled
            and self.water_fill.channel == self.cooling_fan.channel
        ):
            raise ValueError("Hai rule tự động không được dùng cùng một relay")
        return self


class MqttConfig(BaseModel):
    lwt_keepalive_sec: int = Field(default=10, ge=5, le=300)


class DeviceConfigUpdate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=255)
    location: Optional[str] = Field(default=None, max_length=255)
    relay_channels: list[RelayChannelConfig] = Field(default_factory=list)
    automation_rules: AutomationRules = Field(default_factory=AutomationRules)
    mqtt_config: MqttConfig = Field(default_factory=MqttConfig)

    @model_validator(mode="after")
    def validate_unique_relay_ids(self):
        relay_ids = [channel.id for channel in self.relay_channels]
        if len(relay_ids) != len(set(relay_ids)):
            raise ValueError("Danh sách relay không được trùng id")
        return self


class DeviceConfigResponse(DeviceConfigUpdate):
    device_id: str
    camera_sec: int = 30
    sensor_sec: int = 10
    is_active: bool = True
