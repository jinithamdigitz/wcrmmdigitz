-- Migration 015: WhatsApp Config Registration

ALTER TABLE whatsapp_config
    ADD COLUMN registered_at DATETIME(3) NULL,
    ADD COLUMN subscribed_apps_at DATETIME(3) NULL,
    ADD COLUMN last_registration_error TEXT NULL;

CREATE INDEX idx_whatsapp_config_registered_at
    ON whatsapp_config (registered_at);
