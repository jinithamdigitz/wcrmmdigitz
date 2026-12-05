-- Migration 012: Increment flow execution counter atomically

DROP PROCEDURE IF EXISTS increment_flow_execution_count;

DELIMITER $$

CREATE PROCEDURE increment_flow_execution_count(
    IN p_flow_id CHAR(36)
)
BEGIN
    UPDATE flows
    SET
        execution_count = execution_count + 1,
        last_executed_at = CURRENT_TIMESTAMP(3)
    WHERE id = p_flow_id;
END$$

DELIMITER ;
