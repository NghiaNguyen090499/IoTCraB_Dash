# Web Push Notifications

Web Push dùng để gửi cảnh báo về điện thoại khi dashboard không mở.

## Cau hinh VAPID

Sinh key:

```bash
python scripts/generate_vapid_keys.py
```

Copy output vào `.env`:

```env
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
VAPID_SUBJECT=mailto:admin@example.com
PUSH_TTL_SECONDS=900
ALERT_PUSH_ROLES=admin,technician,viewer
```

`VAPID_PRIVATE_KEY` là private key DER base64 cho `pywebpush`. Không đưa giá trị này vào frontend.

## Chay lai service

```bash
docker compose build sensor-service
docker compose up -d sensor-service nginx dashboard
```

Sensor service sẽ tự tạo bảng `push_subscriptions` nếu database chưa có.

## Thu nghiem

1. Mở dashboard bằng HTTPS.
2. Vào trang `Cảnh báo`.
3. Bấm `Bật nhận` trên điện thoại hoặc trình duyệt cần nhận cảnh báo.
4. Bấm `Gửi thử`.
5. Khi sensor vượt ngưỡng, backend gửi Web Push theo `ALERT_PUSH_ROLES`.

## Ghi chu mobile

- Android Chrome/Edge nhận trực tiếp sau khi cấp quyền.
- iPhone/iPad cần iOS/iPadOS 16.4+ và nên thêm dashboard vào Home Screen như PWA.
- Web Push phụ thuộc mạng, pin, quyền notification và chính sách của OS; cảnh báo quan trọng nên có thêm kênh dự phòng.
