---
type: hardware-checklist
tags: [hardware, components, esp32, iot, cua-lot]
status: draft
date: 2026-05-14
---

# Checklist Linh Kiện Phần Cứng — Hệ Thống cuaLot IoT

> Tổng hợp từ: `firmware/src/config.h`, `sensors.cpp`, `relay.cpp`, `ir_led.cpp`, `camera.cpp`, `SML_PRD.md`, `CLAUDE.md`

---

## 1. Vi Điều Khiển & Camera

| # | Linh kiện | Thông số kỹ thuật | Số lượng | Ghi chú |
|---|-----------|-------------------|----------|---------|
| 1 | **ESP32-CAM AI-Thinker** | WiFi 802.11 b/g/n, Camera OV2640, PSRAM 4MB, Flash 4MB | ≥ 1 | Board chính — cần nguồn **5V/3A riêng** (không cấp qua UART programmer) |
| 2 | **Module OV2640** | Tích hợp sẵn trong ESP32-CAM AI-Thinker | — | Đã có trong board, hỗ trợ SVGA (800×600) và UXGA (1600×1200) |

> [!IMPORTANT]
> Hệ thống hỗ trợ ≥ 10 thiết bị ESP32 đồng thời (NFR5). Số lượng board cần mua phụ thuộc vào số ô nuôi cua thực tế.

---

## 2. Cảm Biến (Sensor)

| # | Linh kiện | Thông số kỹ thuật | Số lượng | Ghi chú |
|---|-----------|-------------------|----------|---------|
| 3 | **DHT11** | Nhiệt độ không khí 0–50°C, Độ ẩm 20–80% RH | 1/board | Kết nối GPIO13. **Không dùng DHT22** (firmware đang hard-code DHT11) |
| 4 | **DS18B20 IP67** (chống nước) | Nhiệt độ nước -55°C đến +125°C, độ chính xác ±0.5°C | 1/board | Cắm thẳng vào nước — **bắt buộc dùng loại IP67 chống nước**. Kết nối GPIO12 (OneWire) |

> [!WARNING]
> DS18B20 đọc -127°C = lỗi pullup resistor. Phải mua kèm điện trở 4.7kΩ (xem mục 5).

---

## 3. Relay & Thiết Bị Chấp Hành (Actuator)

| # | Linh kiện | Thông số kỹ thuật | Số lượng | Ghi chú |
|---|-----------|-------------------|----------|---------|
| 5 | **Module Relay 4 kênh** | 5V, Active LOW, tiếp điểm 10A/250VAC | 1/board | Kênh 1: Bơm khí · Kênh 2: Đèn IR phụ · Kênh 3: Bơm nước · Kênh 4: Dự phòng |
| 6 | **Bơm khí (Air pump)** | 220V hoặc 12V tùy thiết kế bể | 1/hệ thống | Điều khiển qua Relay kênh 1 |
| 7 | **Bơm nước (Water pump)** | Tùy áp lực thực tế | 1/hệ thống | Điều khiển qua Relay kênh 3 |
| 8 | **IR LED 940nm** | 940nm, điều khiển PWM (0–100%), dùng GPIO4 (Flash LED onboard) | — | AI-Thinker ESP32-CAM **đã có IR LED onboard** tại GPIO4. Nếu cần mở rộng thêm: mua IR LED 940nm + transistor NPN |

---

## 4. Điện Trở & Linh Kiện Phụ

| # | Linh kiện | Thông số kỹ thuật | Số lượng | Ghi chú |
|---|-----------|-------------------|----------|---------|
| 9 | **Điện trở 4.7kΩ** | 1/4W, tolerance 5% | 1/DS18B20 | **Bắt buộc** — pullup DATA–VCC cho DS18B20. Thiếu = đọc -127°C |
| 10 | **Breadboard / PCB Proto** | — | 1/board | Để hàn/cắm mạch |
| 11 | **Dây đấu nối Dupont** | Male-Female, Female-Female | 1 bộ | Nối cảm biến → ESP32 |
| 12 | **Header pin 2.54mm** | — | 1 bộ | Nếu cần hàn thêm chân |

---

## 5. Nguồn Điện

| # | Linh kiện | Thông số kỹ thuật | Số lượng | Ghi chú |
|---|-----------|-------------------|----------|---------|
| 13 | **Adapter nguồn 5V/3A** | Đầu cắm USB-A hoặc terminal screw | 1/ESP32-CAM | **Bắt buộc cấp nguồn riêng** — không dùng nguồn qua UART programmer |
| 14 | **Module hạ áp LM2596 / XL4016** (tùy chọn) | Input 12V → Output 5V | 1 | Nếu dùng chung nguồn 12V với bơm → hạ xuống 5V cho ESP32 |

---

## 6. Lập Trình & Debug

| # | Linh kiện | Thông số kỹ thuật | Số lượng | Ghi chú |
|---|-----------|-------------------|----------|---------|
| 15 | **FTDI USB-UART / CH340** | USB sang TTL 3.3V/5V | 1 | Nạp firmware ban đầu. Sau đó có thể dùng OTA qua WiFi |
| 16 | **Cáp USB Micro-B hoặc Type-A** | — | 1 | Tùy loại module FTDI |

---

## 7. Hạ Tầng Server (Nếu Mua Phần Cứng Riêng)

> Nếu deploy trên cloud (VPS/VM) thì bỏ qua mục này.

| # | Linh kiện | Thông số kỹ thuật | Số lượng | Ghi chú |
|---|-----------|-------------------|----------|---------|
| 17 | **Server / Mini PC** | Ubuntu 22.04 LTS, RAM ≥ 8GB (16GB nếu chạy YOLOv8), SSD ≥ 64GB | 1 | Chạy Docker Compose: Mosquitto, PostgreSQL, InfluxDB, Redis, MinIO, 4 FastAPI |
| 18 | **Switch mạng LAN** (tùy chọn) | 4–8 port | 1 | Nếu ESP32 và server cùng LAN nội bộ |
| 19 | **Router WiFi** | Hỗ trợ 2.4GHz (ESP32 không hỗ trợ 5GHz) | 1 | **Chú ý**: ESP32 chỉ kết nối được WiFi **2.4GHz** |

---

## Tổng Kết — Cho 1 Node ESP32

| Nhóm | Số loại linh kiện |
|------|-------------------|
| Vi điều khiển & Camera | 1 |
| Cảm biến | 2 |
| Relay & Chấp hành | 3 (board relay + 2 bơm) |
| Linh kiện phụ | 4 |
| Nguồn điện | 1–2 |
| Lập trình | 1 |
| **Tổng** | **~12–14 loại** |

---

## Lưu Ý Quan Trọng

> [!CAUTION]
> - ESP32-CAM **không có chân USB onboard** → bắt buộc có module FTDI để nạp lần đầu.
> - ESP32 chỉ kết nối WiFi **2.4GHz** — kiểm tra router trước khi lắp đặt.
> - Relay Module **Active LOW** — GPIO = LOW là bật relay. Đặt mua đúng loại (thường ghi "Low Level Trigger").
> - DS18B20 trong nước: chọn loại có **vỏ inox IP67** không phải TO-92 thông thường.

---

*Cập nhật: 2026-05-14 | Nguồn: `firmware/src/config.h`, `SML_PRD.md`, `CLAUDE.md`*
