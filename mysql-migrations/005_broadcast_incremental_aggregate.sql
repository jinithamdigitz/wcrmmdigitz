USE wcrm;

-- ============================================================
-- Migration 005
-- Incremental broadcast aggregate counters
-- ============================================================

DELIMITER $$

-- ------------------------------------------------------------
-- Procedure: bump a single broadcast counter
-- ------------------------------------------------------------
DROP PROCEDURE IF EXISTS _bcast_bump$$

CREATE PROCEDURE _bcast_bump(
    IN p_broadcast_id CHAR(36),
    IN p_column VARCHAR(50),
    IN p_delta INT
)
BEGIN
    IF p_column = 'sent_count' THEN
        UPDATE broadcasts
        SET sent_count = GREATEST(0, sent_count + p_delta),
            updated_at = CURRENT_TIMESTAMP(3)
        WHERE id = p_broadcast_id;

    ELSEIF p_column = 'delivered_count' THEN
        UPDATE broadcasts
        SET delivered_count = GREATEST(0, delivered_count + p_delta),
            updated_at = CURRENT_TIMESTAMP(3)
        WHERE id = p_broadcast_id;

    ELSEIF p_column = 'read_count' THEN
        UPDATE broadcasts
        SET read_count = GREATEST(0, read_count + p_delta),
            updated_at = CURRENT_TIMESTAMP(3)
        WHERE id = p_broadcast_id;

    ELSEIF p_column = 'replied_count' THEN
        UPDATE broadcasts
        SET replied_count = GREATEST(0, replied_count + p_delta),
            updated_at = CURRENT_TIMESTAMP(3)
        WHERE id = p_broadcast_id;

    ELSEIF p_column = 'failed_count' THEN
        UPDATE broadcasts
        SET failed_count = GREATEST(0, failed_count + p_delta),
            updated_at = CURRENT_TIMESTAMP(3)
        WHERE id = p_broadcast_id;
    END IF;
END$$


-- ------------------------------------------------------------
-- Procedure: recompute broadcast counts
-- Safety net if counters ever drift
-- ------------------------------------------------------------
DROP PROCEDURE IF EXISTS recompute_broadcast_counts$$

CREATE PROCEDURE recompute_broadcast_counts(
    IN p_broadcast_id CHAR(36)
)
BEGIN
    UPDATE broadcasts b
    LEFT JOIN (
        SELECT
            broadcast_id,

            SUM(
                CASE
                    WHEN status IN ('sent', 'delivered', 'read', 'replied')
                    THEN 1 ELSE 0
                END
            ) AS sent_count,

            SUM(
                CASE
                    WHEN status IN ('delivered', 'read', 'replied')
                    THEN 1 ELSE 0
                END
            ) AS delivered_count,

            SUM(
                CASE
                    WHEN status IN ('read', 'replied')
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
        WHERE broadcast_id = p_broadcast_id
        GROUP BY broadcast_id
    ) agg ON agg.broadcast_id = b.id

    SET
        b.sent_count = COALESCE(agg.sent_count, 0),
        b.delivered_count = COALESCE(agg.delivered_count, 0),
        b.read_count = COALESCE(agg.read_count, 0),
        b.replied_count = COALESCE(agg.replied_count, 0),
        b.failed_count = COALESCE(agg.failed_count, 0),
        b.updated_at = CURRENT_TIMESTAMP(3)

    WHERE b.id = p_broadcast_id;
END$$


-- ------------------------------------------------------------
-- INSERT trigger
-- ------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_broadcast_recipients_after_insert$$

CREATE TRIGGER trg_broadcast_recipients_after_insert
AFTER INSERT ON broadcast_recipients
FOR EACH ROW
BEGIN

    IF NEW.status = 'sent' THEN
        CALL _bcast_bump(NEW.broadcast_id, 'sent_count', 1);

    ELSEIF NEW.status = 'delivered' THEN
        CALL _bcast_bump(NEW.broadcast_id, 'sent_count', 1);
        CALL _bcast_bump(NEW.broadcast_id, 'delivered_count', 1);

    ELSEIF NEW.status = 'read' THEN
        CALL _bcast_bump(NEW.broadcast_id, 'sent_count', 1);
        CALL _bcast_bump(NEW.broadcast_id, 'delivered_count', 1);
        CALL _bcast_bump(NEW.broadcast_id, 'read_count', 1);

    ELSEIF NEW.status = 'replied' THEN
        CALL _bcast_bump(NEW.broadcast_id, 'sent_count', 1);
        CALL _bcast_bump(NEW.broadcast_id, 'delivered_count', 1);
        CALL _bcast_bump(NEW.broadcast_id, 'read_count', 1);
        CALL _bcast_bump(NEW.broadcast_id, 'replied_count', 1);

    ELSEIF NEW.status = 'failed' THEN
        CALL _bcast_bump(NEW.broadcast_id, 'failed_count', 1);
    END IF;

END$$


-- ------------------------------------------------------------
-- DELETE trigger
-- ------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_broadcast_recipients_after_delete$$

CREATE TRIGGER trg_broadcast_recipients_after_delete
AFTER DELETE ON broadcast_recipients
FOR EACH ROW
BEGIN

    IF OLD.status = 'sent' THEN
        CALL _bcast_bump(OLD.broadcast_id, 'sent_count', -1);

    ELSEIF OLD.status = 'delivered' THEN
        CALL _bcast_bump(OLD.broadcast_id, 'sent_count', -1);
        CALL _bcast_bump(OLD.broadcast_id, 'delivered_count', -1);

    ELSEIF OLD.status = 'read' THEN
        CALL _bcast_bump(OLD.broadcast_id, 'sent_count', -1);
        CALL _bcast_bump(OLD.broadcast_id, 'delivered_count', -1);
        CALL _bcast_bump(OLD.broadcast_id, 'read_count', -1);

    ELSEIF OLD.status = 'replied' THEN
        CALL _bcast_bump(OLD.broadcast_id, 'sent_count', -1);
        CALL _bcast_bump(OLD.broadcast_id, 'delivered_count', -1);
        CALL _bcast_bump(OLD.broadcast_id, 'read_count', -1);
        CALL _bcast_bump(OLD.broadcast_id, 'replied_count', -1);

    ELSEIF OLD.status = 'failed' THEN
        CALL _bcast_bump(OLD.broadcast_id, 'failed_count', -1);
    END IF;

END$$


-- ------------------------------------------------------------
-- UPDATE trigger
-- ------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_broadcast_recipients_after_update$$

CREATE TRIGGER trg_broadcast_recipients_after_update
AFTER UPDATE ON broadcast_recipients
FOR EACH ROW
BEGIN

    IF OLD.status <> NEW.status THEN

        -- Remove OLD status contribution
        IF OLD.status = 'sent' THEN
            CALL _bcast_bump(OLD.broadcast_id, 'sent_count', -1);

        ELSEIF OLD.status = 'delivered' THEN
            CALL _bcast_bump(OLD.broadcast_id, 'sent_count', -1);
            CALL _bcast_bump(OLD.broadcast_id, 'delivered_count', -1);

        ELSEIF OLD.status = 'read' THEN
            CALL _bcast_bump(OLD.broadcast_id, 'sent_count', -1);
            CALL _bcast_bump(OLD.broadcast_id, 'delivered_count', -1);
            CALL _bcast_bump(OLD.broadcast_id, 'read_count', -1);

        ELSEIF OLD.status = 'replied' THEN
            CALL _bcast_bump(OLD.broadcast_id, 'sent_count', -1);
            CALL _bcast_bump(OLD.broadcast_id, 'delivered_count', -1);
            CALL _bcast_bump(OLD.broadcast_id, 'read_count', -1);
            CALL _bcast_bump(OLD.broadcast_id, 'replied_count', -1);

        ELSEIF OLD.status = 'failed' THEN
            CALL _bcast_bump(OLD.broadcast_id, 'failed_count', -1);
        END IF;


        -- Add NEW status contribution
        IF NEW.status = 'sent' THEN
            CALL _bcast_bump(NEW.broadcast_id, 'sent_count', 1);

        ELSEIF NEW.status = 'delivered' THEN
            CALL _bcast_bump(NEW.broadcast_id, 'sent_count', 1);
            CALL _bcast_bump(NEW.broadcast_id, 'delivered_count', 1);

        ELSEIF NEW.status = 'read' THEN
            CALL _bcast_bump(NEW.broadcast_id, 'sent_count', 1);
            CALL _bcast_bump(NEW.broadcast_id, 'delivered_count', 1);
            CALL _bcast_bump(NEW.broadcast_id, 'read_count', 1);

        ELSEIF NEW.status = 'replied' THEN
            CALL _bcast_bump(NEW.broadcast_id, 'sent_count', 1);
            CALL _bcast_bump(NEW.broadcast_id, 'delivered_count', 1);
            CALL _bcast_bump(NEW.broadcast_id, 'read_count', 1);
            CALL _bcast_bump(NEW.broadcast_id, 'replied_count', 1);

        ELSEIF NEW.status = 'failed' THEN
            CALL _bcast_bump(NEW.broadcast_id, 'failed_count', 1);
        END IF;

    END IF;

END$$

DELIMITER ;