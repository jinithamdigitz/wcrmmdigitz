USE wcrm;

-- ============================================================
-- 007: Atomic automation execution counter
-- ============================================================

DROP PROCEDURE IF EXISTS increment_automation_execution_count;

DELIMITER $$

CREATE PROCEDURE increment_automation_execution_count(
    IN p_automation_id CHAR(36)
)
BEGIN
    UPDATE automations
    SET
        execution_count = execution_count + 1,
        last_executed_at = CURRENT_TIMESTAMP(3)
    WHERE id = p_automation_id;
END$$

DELIMITER ;