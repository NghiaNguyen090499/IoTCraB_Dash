---
type: sml-index
tags: [index, sml]
status: active
date: 2026-05-13
---

# SML Index — cuaLot IoT System

## Foundation
- [[SML_STACK]] — Tech stack, công nghệ, quy tắc đặt tên
- [[SML_PRD]] — Product requirements, vấn đề, yêu cầu
- [[SML_MVP]] — Roadmap theo phase, trạng thái hiện tại
- [[SML_UX]] — Design system, layout, RBAC UI rules

## API Specs
- (chưa có — bổ sung sau khi implement từng service)

## Decisions
- (chưa có — bổ sung khi có quyết định kiến trúc quan trọng)

## Patterns
- (chưa có — bổ sung khi pattern được chốt)

## Key Constraints
- ESP32-CAM nguồn: 5V/3A riêng (không cấp qua UART)
- DS18B20: bắt buộc 4.7kΩ pullup DATA-VCC
- YOLOv8n (nano) cho CPU inference ~200-400ms
- JWT access_token 15 phút, refresh 7 ngày, lưu trong memory (không localStorage)
- MQTT image: QoS 0, max_packet_size 512000 bytes
