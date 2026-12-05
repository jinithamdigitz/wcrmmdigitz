
USE wcrm;

-- ============================================================
-- 010: Conversational flows
-- ============================================================

-- 1. Allow interactive messages
ALTER TABLE messages
    DROP CHECK chk_messages_content_type;

ALTER TABLE messages
    ADD CONSTRAINT chk_messages_content_type
    CHECK (
        content_type IN (
            'text', 'image', 'document', 'audio', 'video',
            'location', 'template', 'interactive'
        )
    );

-- Add interactive reply ID only if missing
DROP PROCEDURE IF EXISTS add_interactive_reply_column;

DELIMITER $$

CREATE PROCEDURE add_interactive_reply_column()
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'messages'
          AND COLUMN_NAME = 'interactive_reply_id'
    ) THEN
        ALTER TABLE messages
            ADD COLUMN interactive_reply_id TEXT NULL;
    END IF;
END$$

DELIMITER ;

CALL add_interactive_reply_column();
DROP PROCEDURE IF EXISTS add_interactive_reply_column;


-- 2. Flows
CREATE TABLE IF NOT EXISTS flows (
    id CHAR(36) NOT NULL PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    name VARCHAR(255) NOT NULL,
    description TEXT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'draft',
    trigger_type VARCHAR(50) NOT NULL,
    trigger_config JSON NOT NULL,
    entry_node_id VARCHAR(255) NULL,
    fallback_policy JSON NOT NULL,
    execution_count INT NOT NULL DEFAULT 0,
    last_executed_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
        ON UPDATE CURRENT_TIMESTAMP(3),

    INDEX idx_flows_active_trigger (user_id, trigger_type, status),

    CONSTRAINT chk_flows_status
        CHECK (status IN ('draft', 'active', 'archived')),

    CONSTRAINT chk_flows_trigger_type
        CHECK (trigger_type IN (
            'keyword', 'first_inbound_message', 'manual'
        )),

    CONSTRAINT fk_flows_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- 3. Flow nodes
CREATE TABLE IF NOT EXISTS flow_nodes (
    id CHAR(36) NOT NULL PRIMARY KEY,
    flow_id CHAR(36) NOT NULL,
    node_key VARCHAR(255) NOT NULL,
    node_type VARCHAR(50) NOT NULL,
    config JSON NOT NULL,
    position_x INT NOT NULL DEFAULT 0,
    position_y INT NOT NULL DEFAULT 0,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE KEY uq_flow_nodes_flow_key (flow_id, node_key),
    INDEX idx_flow_nodes_flow (flow_id),

    CONSTRAINT chk_flow_nodes_type
        CHECK (node_type IN (
            'start', 'send_buttons', 'send_list', 'send_message',
            'collect_input', 'condition', 'set_tag', 'handoff',
            'http_fetch', 'end'
        )),

    CONSTRAINT fk_flow_nodes_flow
        FOREIGN KEY (flow_id) REFERENCES flows(id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- 4. Flow runs
CREATE TABLE IF NOT EXISTS flow_runs (
    id CHAR(36) NOT NULL PRIMARY KEY,
    flow_id CHAR(36) NOT NULL,
    user_id CHAR(36) NOT NULL,
    contact_id CHAR(36) NULL,
    conversation_id CHAR(36) NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'active',
    current_node_key VARCHAR(255) NULL,
    last_prompt_message_id CHAR(36) NULL,
    vars JSON NOT NULL,
    reprompt_count INT NOT NULL DEFAULT 0,
    started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    last_advanced_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    ended_at DATETIME(3) NULL,
    end_reason TEXT NULL,

    INDEX idx_flow_runs_active_advanced (status, last_advanced_at),
    INDEX idx_flow_runs_flow_started (flow_id, started_at),

    CONSTRAINT chk_flow_runs_status
        CHECK (status IN (
            'active', 'completed', 'handed_off', 'timed_out',
            'paused_by_agent', 'failed'
        )),

    CONSTRAINT fk_flow_runs_flow
        FOREIGN KEY (flow_id) REFERENCES flows(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_flow_runs_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE,

    -- Keep deletes explicit because the active-run guard is generated from contact_id.
    CONSTRAINT fk_flow_runs_contact
        FOREIGN KEY (contact_id) REFERENCES contacts(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_flow_runs_conversation
        FOREIGN KEY (conversation_id) REFERENCES conversations(id)
        ON DELETE SET NULL,

    CONSTRAINT fk_flow_runs_prompt_message
        FOREIGN KEY (last_prompt_message_id) REFERENCES messages(id)
        ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- At most one active run per user/contact.
-- MySQL has no partial unique indexes, so use a generated column.
ALTER TABLE flow_runs
    ADD COLUMN active_contact_guard CHAR(36)
    GENERATED ALWAYS AS (
        CASE WHEN status = 'active' THEN contact_id ELSE NULL END
    ) STORED;

CREATE UNIQUE INDEX uq_flow_runs_active_contact
    ON flow_runs(user_id, active_contact_guard);


-- 5. Flow run events
CREATE TABLE IF NOT EXISTS flow_run_events (
    id CHAR(36) NOT NULL PRIMARY KEY,
    flow_run_id CHAR(36) NOT NULL,
    event_type VARCHAR(50) NOT NULL,
    node_key VARCHAR(255) NULL,
    payload JSON NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX idx_flow_run_events_run_type (flow_run_id, event_type),
    INDEX idx_flow_run_events_run_time (flow_run_id, created_at),

    CONSTRAINT chk_flow_run_events_type
        CHECK (event_type IN (
            'started', 'node_entered', 'message_sent',
            'reply_received', 'fallback_fired', 'handoff',
            'timeout', 'error', 'completed'
        )),

    CONSTRAINT fk_flow_run_events_run
        FOREIGN KEY (flow_run_id) REFERENCES flow_runs(id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
