-- Migration 014: Message Templates Meta Integration

ALTER TABLE message_templates
    ADD COLUMN sample_values JSON NULL,
    ADD COLUMN meta_template_id TEXT NULL,
    ADD COLUMN rejection_reason TEXT NULL,
    ADD COLUMN quality_score VARCHAR(20) NULL,
    ADD COLUMN header_handle TEXT NULL,
    ADD COLUMN header_media_url TEXT NULL,
    ADD COLUMN submission_error TEXT NULL,
    ADD COLUMN last_submitted_at DATETIME(3) NULL;

ALTER TABLE message_templates
    DROP CHECK chk_template_status;

UPDATE message_templates
SET status = CASE status
    WHEN 'Draft' THEN 'DRAFT'
    WHEN 'Pending' THEN 'PENDING'
    WHEN 'Approved' THEN 'APPROVED'
    WHEN 'Rejected' THEN 'REJECTED'
    ELSE status
END;

ALTER TABLE message_templates
    MODIFY COLUMN status VARCHAR(50) NOT NULL DEFAULT 'DRAFT',
    ADD CONSTRAINT chk_message_templates_status_meta
        CHECK (status IN (
            'DRAFT', 'PENDING', 'APPROVED', 'REJECTED',
            'PAUSED', 'DISABLED', 'IN_APPEAL', 'PENDING_DELETION'
        )),
    ADD CONSTRAINT chk_message_templates_quality_score
        CHECK (quality_score IS NULL OR quality_score IN ('GREEN', 'YELLOW', 'RED')),
    ADD CONSTRAINT chk_message_templates_buttons_shape
        CHECK (
            buttons IS NULL OR (
                JSON_TYPE(buttons) = 'ARRAY'
                AND JSON_LENGTH(buttons) <= 10
            )
        );

CREATE UNIQUE INDEX message_templates_user_name_language_key
    ON message_templates (user_id, name, language);

CREATE INDEX idx_message_templates_meta_template_id
    ON message_templates (meta_template_id(191));
