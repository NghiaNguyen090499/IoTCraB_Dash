-- ==============================================================
-- @nhom      : cuaLot-system / Database
-- @chucnang  : Khởi tạo schema PostgreSQL cho toàn bộ hệ thống
--              - Bảng users, audit_log (Auth Service)
--              - Bảng detection_events (Vision Service)
--              - Bảng device_config, relay_schedule (Control Service)
--              - Bảng alert_config (Sensor Service)
-- @lienquan  : docker-compose.yml, services/auth/models.py
-- @alias     : database, schema, migration, postgresql
-- ==============================================================

-- Bật extension uuid
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ── Auth: Bảng người dùng ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    google_id   VARCHAR(255) UNIQUE NOT NULL,
    email       VARCHAR(255) UNIQUE NOT NULL,
    full_name   VARCHAR(255),
    avatar_url  TEXT,
    role        VARCHAR(50) NOT NULL DEFAULT 'viewer'
                    CHECK (role IN ('admin', 'technician', 'viewer')),
    is_active   BOOLEAN DEFAULT true,
    created_at  TIMESTAMPTZ DEFAULT NOW(),
    last_login  TIMESTAMPTZ
);

-- Index tìm kiếm nhanh theo email và google_id
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id);

-- ── Auth: Audit log ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS audit_log (
    id          BIGSERIAL PRIMARY KEY,
    user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
    action      VARCHAR(255) NOT NULL,  -- 'relay.on', 'user.role_change', v.v.
    detail      JSONB,                  -- Chi tiết hành động
    ip_address  INET,
    created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_log_user_id ON audit_log(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_action ON audit_log(action);

-- ── Vision: Sự kiện phát hiện cua lột ────────────────────────
CREATE TABLE IF NOT EXISTS detection_events (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id       VARCHAR(100) NOT NULL,
    image_url       TEXT NOT NULL,          -- MinIO URL đầy đủ
    thumbnail_url   TEXT,                   -- URL thumbnail nhỏ hơn
    detected_at     TIMESTAMPTZ NOT NULL,
    result          VARCHAR(50)             -- 'molting' | 'normal' | 'uncertain'
                        CHECK (result IN ('molting', 'normal', 'uncertain')),
    confidence      FLOAT CHECK (confidence >= 0 AND confidence <= 1),
    bbox            JSONB,                  -- {x: float, y: float, w: float, h: float}
    is_confirmed    BOOLEAN DEFAULT NULL,   -- null=chưa xác nhận, true/false
    confirmed_by    UUID REFERENCES users(id) ON DELETE SET NULL,
    confirmed_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_detection_device_id ON detection_events(device_id);
CREATE INDEX IF NOT EXISTS idx_detection_detected_at ON detection_events(detected_at DESC);
CREATE INDEX IF NOT EXISTS idx_detection_result ON detection_events(result);

-- ── Notifications: Web Push subscriptions ────────────────────
CREATE TABLE IF NOT EXISTS push_subscriptions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint        TEXT NOT NULL UNIQUE,
    p256dh          TEXT NOT NULL,
    auth            TEXT NOT NULL,
    expiration_time BIGINT,
    user_agent      TEXT,
    enabled         BOOLEAN DEFAULT true,
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    updated_at      TIMESTAMPTZ DEFAULT NOW(),
    last_success_at TIMESTAMPTZ,
    last_error      TEXT
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id ON push_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_enabled ON push_subscriptions(enabled);

-- ── Control: Cấu hình thiết bị ───────────────────────────────
CREATE TABLE IF NOT EXISTS device_config (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id   VARCHAR(100) UNIQUE NOT NULL,
    name        VARCHAR(255),                -- Tên thân thiện: "Bể 01"
    location    VARCHAR(255),                -- Vị trí: "Dãy A"
    camera_sec  INTEGER DEFAULT 30,          -- Chu kỳ chụp ảnh (giây)
    sensor_sec  INTEGER DEFAULT 10,          -- Chu kỳ đọc cảm biến (giây)
    relay_channels JSONB DEFAULT '[]'::jsonb, -- Tên/mô tả relay hiển thị trên Dashboard
    automation_rules JSONB DEFAULT '{}'::jsonb, -- Rule tự động bật/tắt relay theo sensor
    mqtt_config JSONB DEFAULT '{}'::jsonb,   -- Runtime MQTT config như LWT keepalive
    is_active   BOOLEAN DEFAULT true,
    created_at  TIMESTAMPTZ DEFAULT NOW(),
    updated_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ── Control: Lịch bật/tắt relay ──────────────────────────────
CREATE TABLE IF NOT EXISTS relay_schedule (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id   VARCHAR(100) NOT NULL,
    channel     INTEGER NOT NULL CHECK (channel BETWEEN 1 AND 4),
    channel_name VARCHAR(100),               -- 'Bơm khí', 'Đèn IR', v.v.
    cron_on     VARCHAR(100) NOT NULL,       -- Cron expression bật
    cron_off    VARCHAR(100) NOT NULL,       -- Cron expression tắt
    enabled     BOOLEAN DEFAULT true,
    created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_relay_schedule_device ON relay_schedule(device_id);

-- ── Sensor: Ngưỡng cảnh báo ──────────────────────────────────
CREATE TABLE IF NOT EXISTS alert_config (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id       VARCHAR(100) UNIQUE NOT NULL,
    min_temp_water  FLOAT DEFAULT 20.0,      -- Nhiệt độ nước tối thiểu (°C)
    max_temp_water  FLOAT DEFAULT 35.0,      -- Nhiệt độ nước tối đa (°C)
    min_temp_air    FLOAT DEFAULT 15.0,      -- Nhiệt độ không khí tối thiểu
    max_temp_air    FLOAT DEFAULT 40.0,      -- Nhiệt độ không khí tối đa
    min_humidity    FLOAT DEFAULT 50.0,      -- Độ ẩm tối thiểu (%)
    max_humidity    FLOAT DEFAULT 95.0,      -- Độ ẩm tối đa (%)
    alert_email     VARCHAR(255),            -- Email nhận cảnh báo
    updated_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_at      TIMESTAMPTZ DEFAULT NOW()
);

-- ── Seed data: Admin user mẫu (cần cập nhật google_id thực) ──
-- INSERT INTO users (google_id, email, full_name, role)
-- VALUES ('REPLACE_WITH_REAL_GOOGLE_ID', 'admin@example.com', 'Admin', 'admin');

-- ── Seed data: Device mẫu ─────────────────────────────────────
INSERT INTO device_config (device_id, name, location)
VALUES ('esp32cam_001', 'Camera Bể 01', 'Dãy A - Bể 1')
ON CONFLICT (device_id) DO NOTHING;

INSERT INTO device_config (device_id, name, location, relay_channels, automation_rules)
VALUES (
    'esp32_devkit_001',
    'Bể DevKit 01',
    '',
    '[
        {"id": 1, "name": "Relay GPIO5", "description": "Kênh 1"},
        {"id": 2, "name": "Relay D18", "description": "GPIO18 / channel 2"},
        {"id": 3, "name": "Bơm nước", "description": "Cấp nước tự động"},
        {"id": 4, "name": "Quạt", "description": "Làm mát khi nhiệt độ cao"}
    ]'::jsonb,
    '{
        "water_fill": {"enabled": false, "channel": 3, "start_below": 20, "stop_at_or_above": 80},
        "cooling_fan": {"enabled": false, "channel": 4, "metric": "temp_air", "start_above": 35, "stop_at_or_below": 32}
    }'::jsonb
)
ON CONFLICT (device_id) DO NOTHING;

INSERT INTO alert_config (device_id)
VALUES ('esp32cam_001')
ON CONFLICT (device_id) DO NOTHING;
