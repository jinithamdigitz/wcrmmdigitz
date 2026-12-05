USE wcrm;

-- ============================================================
-- 009: Message replies and reactions
-- ============================================================

-- Ensure reply schema exists before adding its self-referencing foreign key.
DROP PROCEDURE IF EXISTS ensure_message_reply_schema;

DELIMITER $$

CREATE PROCEDURE ensure_message_reply_schema()
BEGIN
    DECLARE v_table_count INT DEFAULT 0;
    DECLARE v_column_count INT DEFAULT 0;
    DECLARE v_column_type VARCHAR(64) DEFAULT NULL;
    DECLARE v_column_nullable VARCHAR(3) DEFAULT NULL;
    DECLARE v_named_index_count INT DEFAULT 0;
    DECLARE v_named_index_column VARCHAR(64) DEFAULT NULL;
    DECLARE v_named_index_position INT DEFAULT NULL;
    DECLARE v_leading_index_count INT DEFAULT 0;
    DECLARE v_foreign_key_count INT DEFAULT 0;
    DECLARE v_foreign_key_name VARCHAR(64) DEFAULT NULL;
    DECLARE v_foreign_key_table VARCHAR(64) DEFAULT NULL;
    DECLARE v_foreign_key_column VARCHAR(64) DEFAULT NULL;
    DECLARE v_foreign_key_columns INT DEFAULT 0;
    DECLARE v_foreign_key_delete_rule VARCHAR(16) DEFAULT NULL;
    DECLARE v_orphan_count BIGINT DEFAULT 0;

    SELECT COUNT(*) INTO v_table_count
    FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'messages'
      AND TABLE_TYPE = 'BASE TABLE';

    IF v_table_count <> 1 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Cannot add message reply schema: messages table is missing';
    END IF;

    SELECT COUNT(*), MAX(COLUMN_TYPE), MAX(IS_NULLABLE)
    INTO v_column_count, v_column_type, v_column_nullable
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'messages'
      AND COLUMN_NAME = 'reply_to_message_id';

    IF v_column_count = 1 AND (
        LOWER(v_column_type) <> 'char(36)'
        OR v_column_nullable <> 'YES'
    ) THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Cannot add message reply schema: reply_to_message_id has an unexpected definition';
    END IF;

    SELECT COUNT(*), MAX(COLUMN_NAME), MAX(SEQ_IN_INDEX)
    INTO v_named_index_count, v_named_index_column, v_named_index_position
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'messages'
      AND INDEX_NAME = 'idx_messages_reply_to';

    IF v_named_index_count > 0 AND (
        v_named_index_count <> 1
        OR v_named_index_column <> 'reply_to_message_id'
        OR v_named_index_position <> 1
    ) THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Cannot add message reply schema: idx_messages_reply_to has an unexpected definition';
    END IF;

    SELECT COUNT(*) INTO v_leading_index_count
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'messages'
      AND COLUMN_NAME = 'reply_to_message_id'
      AND SEQ_IN_INDEX = 1;

    SELECT COUNT(*), MAX(CONSTRAINT_NAME), MAX(REFERENCED_TABLE_NAME),
           MAX(REFERENCED_COLUMN_NAME)
    INTO v_foreign_key_count, v_foreign_key_name, v_foreign_key_table,
         v_foreign_key_column
    FROM information_schema.KEY_COLUMN_USAGE
    WHERE CONSTRAINT_SCHEMA = DATABASE()
      AND TABLE_NAME = 'messages'
      AND COLUMN_NAME = 'reply_to_message_id'
      AND REFERENCED_TABLE_NAME IS NOT NULL;

    IF v_foreign_key_count > 1 OR (
        v_foreign_key_count = 1 AND (
            v_foreign_key_table <> 'messages'
            OR v_foreign_key_column <> 'id'
        )
    ) THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Cannot add message reply schema: reply foreign key has an unexpected definition';
    END IF;

    IF v_foreign_key_count = 1 THEN
        SELECT COUNT(*) INTO v_foreign_key_columns
        FROM information_schema.KEY_COLUMN_USAGE
        WHERE CONSTRAINT_SCHEMA = DATABASE()
          AND TABLE_NAME = 'messages'
          AND CONSTRAINT_NAME = v_foreign_key_name;

        IF v_foreign_key_columns <> 1 THEN
            SIGNAL SQLSTATE '45000'
                SET MESSAGE_TEXT = 'Cannot add message reply schema: reply foreign key must be single-column';
        END IF;

        SELECT DELETE_RULE INTO v_foreign_key_delete_rule
        FROM information_schema.REFERENTIAL_CONSTRAINTS
        WHERE CONSTRAINT_SCHEMA = DATABASE()
          AND TABLE_NAME = 'messages'
          AND CONSTRAINT_NAME = v_foreign_key_name;

        IF v_foreign_key_delete_rule <> 'SET NULL' THEN
            SIGNAL SQLSTATE '45000'
                SET MESSAGE_TEXT = 'Cannot add message reply schema: reply foreign key must use ON DELETE SET NULL';
        END IF;
    END IF;

    IF v_column_count = 1 THEN
        SELECT COUNT(*) INTO v_orphan_count
        FROM messages reply
        LEFT JOIN messages parent ON parent.id = reply.reply_to_message_id
        WHERE reply.reply_to_message_id IS NOT NULL
          AND parent.id IS NULL;

        IF v_orphan_count > 0 THEN
            SIGNAL SQLSTATE '45000'
                SET MESSAGE_TEXT = 'Cannot add message reply schema: orphaned reply references require manual review';
        END IF;
    END IF;

    IF v_column_count = 0 THEN
        ALTER TABLE messages
            ADD COLUMN reply_to_message_id CHAR(36) NULL;
    END IF;

    IF v_leading_index_count = 0 THEN
        CREATE INDEX idx_messages_reply_to
            ON messages (reply_to_message_id);
    END IF;

    IF v_foreign_key_count = 0 THEN
        ALTER TABLE messages
            ADD CONSTRAINT fk_messages_reply_to
            FOREIGN KEY (reply_to_message_id)
            REFERENCES messages(id)
            ON DELETE SET NULL;
    END IF;
END$$

DELIMITER ;

CALL ensure_message_reply_schema();
DROP PROCEDURE ensure_message_reply_schema;


-- Message reactions
CREATE TABLE IF NOT EXISTS message_reactions (
    id CHAR(36) NOT NULL PRIMARY KEY,
    message_id CHAR(36) NOT NULL,
    conversation_id CHAR(36) NOT NULL,
    actor_type VARCHAR(20) NOT NULL,
    actor_id CHAR(36) NULL,
    emoji VARCHAR(100) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE KEY uq_message_reaction_actor (
        message_id,
        actor_type,
        actor_id
    ),

    INDEX idx_message_reactions_conversation (conversation_id),
    INDEX idx_message_reactions_message (message_id),

    CONSTRAINT chk_message_reactions_actor_type
        CHECK (actor_type IN ('customer', 'agent')),

    CONSTRAINT fk_message_reactions_message
        FOREIGN KEY (message_id) REFERENCES messages(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_message_reactions_conversation
        FOREIGN KEY (conversation_id) REFERENCES conversations(id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;