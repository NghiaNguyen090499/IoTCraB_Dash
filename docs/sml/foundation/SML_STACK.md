---
type: sml-foundation
tags: [stack, infrastructure, iot, esp32, fastapi, react]
status: active
date: 2026-05-24
---

# SML_STACK — Technology Stack

## Firmware (ESP32)
- Framework: PlatformIO + Arduino
- Board: AI-Thinker ESP32-CAM và ESP32 DevKit V1
- Libs: PubSubClient, DHT, OneWire, DallasTemperature, esp_camera, ArduinoOTA
- Language: C++17

## Backend Services
| Service | Framework | Port | DB |
|---|---|---|---|
| Auth | FastAPI 0.111 | 8001 | Supabase PostgreSQL + Redis 7 |
| Sensor | FastAPI 0.111 | 8002 | InfluxDB 2 |
| Vision | FastAPI 0.111 + OpenCV DNN/ONNX | 8003 | Supabase PostgreSQL + MinIO |
| Device Control | FastAPI 0.111 | 8004 | Supabase PostgreSQL |

- Python: 3.11
- ORM: SQLAlchemy 2.0 (async)
- MQTT: aiomqtt (async)
- Auth: python-jose (JWT), httpx (Google OAuth2)

## Frontend (Dashboard)
- Framework: React 18 + Vite 5
- UI: shadcn/ui + Tailwind CSS 3
- Charts: Recharts
- Realtime: mqtt.js qua Nginx WSS `/mqtt`
- Auth: @react-oauth/google + axios interceptor
- State: Zustand + React Query v5
- Icons: Lucide React

## Infrastructure
| Service | Image | Port |
|---|---|---|
| MQTT Broker | eclipse-mosquitto:2 | public 8883, internal WS 9001 |
| PostgreSQL | Supabase cloud | external 5432/pooler |
| InfluxDB | influxdb:2.7 | internal 8086 |
| Redis | redis:7-alpine | internal 6379 |
| MinIO | minio/minio | internal 9000/9001 |
| API Gateway | nginx:alpine | public 80, 443 |
| Dashboard | Vite dev server | internal 3000 |

## Quy tắc đặt tên
- Thư mục: kebab-case
- Component: PascalCase
- Hook/util: camelCase
- API endpoint: kebab-case
- MQTT topic: lowercase/snake segment theo code hiện tại
- DB table: snake_case
- Env var: UPPER_SNAKE_CASE
