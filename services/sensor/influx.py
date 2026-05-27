"""
@nhom      : cuaLot-system / Sensor Service
@chucnang  : InfluxDB client wrapper — ghi và query time-series sensor data
             - write_dht11: lưu nhiệt độ KK + độ ẩm
             - write_water_temp: lưu nhiệt độ nước
             - query_latest: lấy dữ liệu mới nhất
             - query_history: lấy lịch sử theo khoảng thời gian
@lienquan  : services/sensor/mqtt_handler.py, services/sensor/main.py
@alias     : influxdb, timeseries, query, write
"""

import os
import logging
import re
from datetime import datetime
from influxdb_client.client.influxdb_client_async import InfluxDBClientAsync
from influxdb_client import Point, WritePrecision

logger = logging.getLogger(__name__)

INFLUX_URL    = os.getenv("INFLUX_URL", "http://influxdb:8086")
INFLUX_TOKEN  = os.getenv("INFLUX_TOKEN", "")
INFLUX_ORG    = os.getenv("INFLUX_ORG", "cuaLot")
INFLUX_BUCKET = os.getenv("INFLUX_BUCKET", "sensor_data")
SENSOR_LATEST_RANGE = os.getenv("SENSOR_LATEST_RANGE", "-24h")
_FLUX_DURATION_RE = re.compile(r"^[1-9][0-9]*(ms|s|m|h|d|w)$")
_FLUX_RELATIVE_RANGE_RE = re.compile(r"^-[1-9][0-9]*(ms|s|m|h|d|w)$")


def _flux_string(value: str) -> str:
    """Escape string literal dùng trong Flux query."""
    return str(value).replace("\\", "\\\\").replace('"', '\\"')


def _flux_time(value: str) -> str:
    """Validate RFC3339/ISO8601 rồi trả literal Flux an toàn."""
    try:
        datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError("Thời gian phải ở định dạng ISO8601/RFC3339") from exc
    return f'time(v: "{_flux_string(value)}")'


def _flux_duration(value: str) -> str:
    if not _FLUX_DURATION_RE.match(str(value)):
        raise ValueError("interval phải có dạng 1m, 10m, 1h, 7d...")
    return str(value)


def _flux_relative_range(value: str) -> str:
    if not _FLUX_RELATIVE_RANGE_RE.match(str(value)):
        raise ValueError("SENSOR_LATEST_RANGE phải có dạng -1h, -24h, -7d...")
    return str(value)


class InfluxClient:
    """Async InfluxDB 2.x client wrapper"""

    def __init__(self):
        self._client = None
        self._write_api = None
        self._query_api = None

    async def connect(self):
        """Kết nối InfluxDB"""
        self._client = InfluxDBClientAsync(
            url=INFLUX_URL,
            token=INFLUX_TOKEN,
            org=INFLUX_ORG,
        )
        self._write_api = self._client.write_api()
        self._query_api = self._client.query_api()
        logger.info(f"[InfluxDB] Kết nối {INFLUX_URL}")

    async def close(self):
        if self._client:
            await self._client.close()

    async def write_dht11(self, device_id: str, temp_air: float, humidity: float):
        """
        Ghi dữ liệu DHT11 vào InfluxDB
        Measurement: sensor_data, tags: device_id, sensor_type=dht11
        """
        point = (
            Point("sensor_data")
            .tag("device_id", device_id)
            .tag("sensor_type", "dht11")
            .field("temp_air", temp_air)
            .field("humidity", humidity)
        )
        await self._write_api.write(bucket=INFLUX_BUCKET, record=point)

    async def write_water_temp(self, device_id: str, temp_water: float):
        """
        Ghi nhiệt độ nước DS18B20 vào InfluxDB
        Measurement: sensor_data, tags: device_id, sensor_type=ds18b20
        """
        point = (
            Point("sensor_data")
            .tag("device_id", device_id)
            .tag("sensor_type", "ds18b20")
            .field("temp_water", temp_water)
        )
        await self._write_api.write(bucket=INFLUX_BUCKET, record=point)

    async def write_water_level(self, device_id: str, raw: float, percent: float):
        """
        Ghi mực nước vào InfluxDB
        Measurement: sensor_data, tags: device_id, sensor_type=water_level
        """
        point = (
            Point("sensor_data")
            .tag("device_id", device_id)
            .tag("sensor_type", "water_level")
            .field("water_level_raw", raw)
            .field("water_level_percent", percent)
        )
        await self._write_api.write(bucket=INFLUX_BUCKET, record=point)

    async def query_latest(self, device_id: str) -> dict:
        """Lấy giá trị mới nhất của từng field trong device."""
        device_id_lit = _flux_string(device_id)
        latest_range = _flux_relative_range(SENSOR_LATEST_RANGE)
        flux = f'''
        from(bucket: "{INFLUX_BUCKET}")
          |> range(start: {latest_range})
          |> filter(fn: (r) => r["_measurement"] == "sensor_data")
          |> filter(fn: (r) => r["device_id"] == "{device_id_lit}")
          |> filter(fn: (r) => contains(
            value: r["_field"],
            set: ["temp_air", "humidity", "temp_water", "water_level_raw", "water_level_percent"]
          ))
          |> group(columns: ["_field"])
          |> last()
        '''
        tables = await self._query_api.query(flux, org=INFLUX_ORG)
        result = {"device_id": device_id}
        latest_ts = None
        for table in tables:
            for record in table.records:
                field = record.values.get("_field")
                if field:
                    result[field] = record.get_value()

                record_time = record.get_time()
                if record_time and (latest_ts is None or record_time > latest_ts):
                    latest_ts = record_time

        if latest_ts is None:
            return None

        for field in ("temp_air", "humidity", "temp_water", "water_level_raw", "water_level_percent"):
            result.setdefault(field, None)
        result["ts"] = latest_ts.isoformat()
        return result

    async def query_history(self, device_id: str, from_time: str, to_time: str, interval: str) -> list:
        """Lấy lịch sử cảm biến với aggregation theo interval"""
        device_id_lit = _flux_string(device_id)
        from_lit = _flux_time(from_time)
        to_lit = _flux_time(to_time)
        interval_lit = _flux_duration(interval)
        flux = f'''
        from(bucket: "{INFLUX_BUCKET}")
          |> range(start: {from_lit}, stop: {to_lit})
          |> filter(fn: (r) => r["device_id"] == "{device_id_lit}")
          |> filter(fn: (r) => r["_measurement"] == "sensor_data")
          |> aggregateWindow(every: {interval_lit}, fn: mean, createEmpty: false, timeSrc: "_start")
          |> group(columns: [])
          |> pivot(rowKey:["_time"], columnKey: ["_field"], valueColumn: "_value")
          |> sort(columns: ["_time"])
        '''
        tables = await self._query_api.query(flux, org=INFLUX_ORG)
        results = []
        for table in tables:
            for record in table.records:
                results.append({
                    "ts":         record.get_time().isoformat(),
                    "temp_air":   record.values.get("temp_air"),
                    "humidity":   record.values.get("humidity"),
                    "temp_water": record.values.get("temp_water"),
                    "water_level_raw": record.values.get("water_level_raw"),
                    "water_level_percent": record.values.get("water_level_percent"),
                })
        return results

    async def query_devices(self) -> list:
        """Lấy danh sách devices, sensor đang kết nối và thời điểm last seen."""
        flux = f'''
        from(bucket: "{INFLUX_BUCKET}")
          |> range(start: -24h)
          |> filter(fn: (r) => r["_measurement"] == "sensor_data")
          |> group(columns: ["device_id", "sensor_type"])
          |> last()
          |> keep(columns: ["device_id", "sensor_type", "_time"])
        '''
        tables = await self._query_api.query(flux, org=INFLUX_ORG)
        devices_by_id = {}

        for table in tables:
            for record in table.records:
                last_seen = record.get_time()
                now = datetime.utcnow().replace(tzinfo=last_seen.tzinfo)
                diff_sec = (now - last_seen).total_seconds()
                device_id = record.values.get("device_id")
                sensor_type = record.values.get("sensor_type") or "unknown"
                if not device_id:
                    continue

                device = devices_by_id.setdefault(
                    device_id,
                    {
                        "device_id": device_id,
                        "last_seen": last_seen,
                        "status": "offline",
                        "sensors": {},
                    },
                )

                if last_seen > device["last_seen"]:
                    device["last_seen"] = last_seen
                device["status"] = "online" if diff_sec < 60 or device["status"] == "online" else "offline"
                device["sensors"][sensor_type] = {
                    "type": sensor_type,
                    "last_seen": last_seen.isoformat(),
                    "status": "online" if diff_sec < 60 else "offline",
                }

        devices = []
        for device in devices_by_id.values():
            devices.append({
                "device_id": device["device_id"],
                "last_seen": device["last_seen"].isoformat(),
                "status": device["status"],
                "sensors": sorted(device["sensors"].values(), key=lambda item: item["type"]),
            })

        return sorted(devices, key=lambda item: item["device_id"])
