USE wcrm;

-- ============================================================
-- WhatsApp message ID
-- ============================================================

ALTER TABLE broadcast_recipients
    ADD COLUMN whatsapp_message_id TEXT NULL;

-- MySQL does not support PostgreSQL's partial unique index.
-- Use a generated column so multiple NULL values are allowed.
ALTER TABLE broadcast_recipients
    ADD COLUMN whatsapp_message_id_unique VARCHAR(191)
GENERATED ALWAYS AS (
    CASE
        WHEN whatsapp_message_id IS NULL THEN NULL
        ELSE LEFT(whatsapp_message_id, 191)
    END
) STORED;

CREATE UNIQUE INDEX idx_broadcast_recipients_wamid
    ON broadcast_recipients (whatsapp_message_id_unique);

CREATE INDEX idx_broadcast_recipients_broadcast_status
    ON broadcast_recipients (broadcast_id, status);

-- ============================================================
-- Recalculate broadcast counts
-- ============================================================

DROP PROCEDURE IF EXISTS recompute_broadcast_counts;

DELIMITER $$

CREATE PROCEDURE recompute_broadcast_counts(IN bid CHAR(36))
BEGIN

    UPDATE broadcasts b
    LEFT JOIN (
        SELECT
            broadcast_id,

            SUM(
                CASE
                    WHEN status IN ('sent','delivered','read','replied')
                    THEN 1 ELSE 0
                END
            ) AS sent_count,

            SUM(
                CASE
                    WHEN status IN ('delivered','read','replied')
                    THEN 1 ELSE 0
                END
            ) AS delivered_count,

            SUM(
                CASE
                    WHEN status IN ('read','replied')
                    THEN 1 ELSE 0
                END
            ) AS read_count,

            SUM(
                CASE
                    WHEN status = 'replied'
                    THEN 1 ELSE 0
                END
            ) AS replied_count,

            SUM(
                CASE
                    WHEN status = 'failed'
                    THEN 1 ELSE 0
                END
            ) AS failed_count

        FROM broadcast_recipients
        WHERE broadcast_id = bid
        GROUP BY broadcast_id

    ) agg ON b.id = agg.broadcast_id

    SET
        b.sent_count = COALESCE(agg.sent_count, 0),
        b.delivered_count = COALESCE(agg.delivered_count, 0),
        b.read_count = COALESCE(agg.read_count, 0),
        b.replied_count = COALESCE(agg.replied_count, 0),
        b.failed_count = COALESCE(agg.failed_count, 0),
        b.updated_at = CURRENT_TIMESTAMP(3)

    WHERE b.id = bid;

END$$

-- ============================================================
-- INSERT trigger
-- ============================================================

DROP TRIGGER IF EXISTS broadcast_recipients_after_insert;

CREATE TRIGGER broadcast_recipients_after_insert
AFTER INSERT ON broadcast_recipients
FOR EACH ROW
BEGIN
    CALL recompute_broadcast_counts(NEW.broadcast_id);
END$$

-- ============================================================
-- UPDATE trigger
-- ============================================================

DROP TRIGGER IF EXISTS broadcast_recipients_after_update;

CREATE TRIGGER broadcast_recipients_after_update
AFTER UPDATE ON broadcast_recipients
FOR EACH ROW
BEGIN

    IF NOT (OLD.status <=> NEW.status) THEN
        CALL recompute_broadcast_counts(NEW.broadcast_id);
    END IF;

END$$

-- ============================================================
-- DELETE trigger
-- ============================================================

DROP TRIGGER IF EXISTS broadcast_recipients_after_delete;

CREATE TRIGGER broadcast_recipients_after_delete
AFTER DELETE ON broadcast_recipients
FOR EACH ROW
BEGIN
    CALL recompute_broadcast_counts(OLD.broadcast_id);
END$$

DELIMITER ;