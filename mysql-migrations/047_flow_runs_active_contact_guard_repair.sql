-- Repair the active-run uniqueness guard and contact FK from migration 010.
-- Pause flow writers before applying; MySQL DDL is not transactional.

DROP PROCEDURE IF EXISTS `_wcrm_repair_flow_runs_active_contact_guard`;

DELIMITER $$

CREATE PROCEDURE `_wcrm_repair_flow_runs_active_contact_guard`()
BEGIN
    DECLARE v_table_count INT DEFAULT 0;
    DECLARE v_column_count INT DEFAULT 0;
    DECLARE v_column_type VARCHAR(64) DEFAULT NULL;
    DECLARE v_generation_expression TEXT DEFAULT NULL;
    DECLARE v_extra VARCHAR(64) DEFAULT NULL;
    DECLARE v_index_count INT DEFAULT 0;
    DECLARE v_index_non_unique INT DEFAULT NULL;
    DECLARE v_index_columns VARCHAR(255) DEFAULT NULL;
    DECLARE v_duplicate_count BIGINT DEFAULT 0;
    DECLARE v_contact_fk_count INT DEFAULT 0;
    DECLARE v_contact_fk_delete_rule VARCHAR(16) DEFAULT NULL;
    DECLARE v_contact_fk_matches INT DEFAULT 0;
    DECLARE v_other_contact_fk_count INT DEFAULT 0;

    SELECT COUNT(*) INTO v_table_count
    FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'flow_runs'
      AND TABLE_TYPE = 'BASE TABLE';

    IF v_table_count <> 1 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Cannot repair flow_runs guard: flow_runs table is missing';
    END IF;

    SELECT COUNT(*), MAX(COLUMN_TYPE), MAX(GENERATION_EXPRESSION), MAX(EXTRA)
    INTO v_column_count, v_column_type, v_generation_expression, v_extra
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'flow_runs'
      AND COLUMN_NAME = 'active_contact_guard';

    IF v_column_count = 1 AND (
        LOWER(v_column_type) <> 'char(36)'
        OR LOCATE('STORED GENERATED', UPPER(v_extra)) = 0
        OR v_generation_expression IS NULL
        OR LOCATE('status', LOWER(v_generation_expression)) = 0
        OR LOCATE('active', LOWER(v_generation_expression)) = 0
        OR LOCATE('contact_id', LOWER(v_generation_expression)) = 0
        OR LOCATE('else', LOWER(v_generation_expression)) = 0
    ) THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Cannot repair flow_runs guard: existing active_contact_guard has an unexpected definition';
    END IF;

    SELECT COUNT(*), MAX(NON_UNIQUE), GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX)
    INTO v_index_count, v_index_non_unique, v_index_columns
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'flow_runs'
      AND INDEX_NAME = 'uq_flow_runs_active_contact';

    IF v_index_count > 0 AND (
        v_index_non_unique <> 0
        OR v_index_columns <> 'user_id,active_contact_guard'
        OR v_index_count <> 2
    ) THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Cannot repair flow_runs guard: existing unique index has an unexpected definition';
    END IF;

    SELECT COUNT(*), MAX(DELETE_RULE)
    INTO v_contact_fk_count, v_contact_fk_delete_rule
    FROM information_schema.REFERENTIAL_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE()
      AND TABLE_NAME = 'flow_runs'
      AND CONSTRAINT_NAME = 'fk_flow_runs_contact';

    SELECT COUNT(*) INTO v_contact_fk_matches
    FROM information_schema.KEY_COLUMN_USAGE
    WHERE CONSTRAINT_SCHEMA = DATABASE()
      AND TABLE_NAME = 'flow_runs'
      AND CONSTRAINT_NAME = 'fk_flow_runs_contact'
      AND COLUMN_NAME = 'contact_id'
      AND REFERENCED_TABLE_NAME = 'contacts'
      AND REFERENCED_COLUMN_NAME = 'id';

    SELECT COUNT(*) INTO v_other_contact_fk_count
    FROM information_schema.KEY_COLUMN_USAGE
    WHERE CONSTRAINT_SCHEMA = DATABASE()
      AND TABLE_NAME = 'flow_runs'
      AND COLUMN_NAME = 'contact_id'
      AND REFERENCED_TABLE_NAME IS NOT NULL
      AND CONSTRAINT_NAME <> 'fk_flow_runs_contact';

    IF v_contact_fk_count > 1
        OR (v_contact_fk_count = 1 AND v_contact_fk_matches <> 1)
        OR v_other_contact_fk_count > 0
        OR (v_contact_fk_delete_rule IS NOT NULL
            AND v_contact_fk_delete_rule NOT IN ('SET NULL', 'RESTRICT', 'NO ACTION')) THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Cannot repair flow_runs guard: contact foreign key has an unexpected definition';
    END IF;

    SELECT COUNT(*) INTO v_duplicate_count
    FROM (
        SELECT user_id, contact_id
        FROM flow_runs
        WHERE status = 'active'
          AND contact_id IS NOT NULL
        GROUP BY user_id, contact_id
        HAVING COUNT(*) > 1
    ) AS duplicate_active_runs;

    IF v_duplicate_count > 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Cannot repair flow_runs guard: duplicate active user/contact runs require manual review';
    END IF;

    IF v_contact_fk_delete_rule = 'SET NULL' THEN
        ALTER TABLE flow_runs
            DROP FOREIGN KEY fk_flow_runs_contact;
    END IF;

    IF v_column_count = 0 THEN
        ALTER TABLE flow_runs
            ADD COLUMN active_contact_guard CHAR(36)
            GENERATED ALWAYS AS (
                CASE WHEN status = 'active' THEN contact_id ELSE NULL END
            ) STORED;
    END IF;

    IF v_index_count = 0 THEN
        CREATE UNIQUE INDEX uq_flow_runs_active_contact
            ON flow_runs (user_id, active_contact_guard);
    END IF;

    IF v_contact_fk_count = 0 OR v_contact_fk_delete_rule = 'SET NULL' THEN
        ALTER TABLE flow_runs
            ADD CONSTRAINT fk_flow_runs_contact
            FOREIGN KEY (contact_id) REFERENCES contacts(id)
            ON DELETE RESTRICT;
    END IF;
END$$

DELIMITER ;

CALL `_wcrm_repair_flow_runs_active_contact_guard`();
DROP PROCEDURE `_wcrm_repair_flow_runs_active_contact_guard`;
