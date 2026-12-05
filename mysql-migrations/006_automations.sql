USE wcrm;

-- ============================================================
-- 006_automations.sql - MySQL conversion
-- ============================================================

-- AUTOMATIONS
CREATE TABLE IF NOT EXISTS automations (
    id CHAR(36) NOT NULL PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    name TEXT NOT NULL,
    description TEXT NULL,
    trigger_type VARCHAR(100) NOT NULL,
    trigger_config JSON NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT FALSE,
    execution_count INT NOT NULL DEFAULT 0,
    last_executed_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
        ON UPDATE CURRENT_TIMESTAMP(3),

    INDEX idx_automations_user_id (user_id),
    INDEX idx_automations_active_trigger (is_active, trigger_type),

    CONSTRAINT fk_automations_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- AUTOMATION_STEPS
CREATE TABLE IF NOT EXISTS automation_steps (
    id CHAR(36) NOT NULL PRIMARY KEY,
    automation_id CHAR(36) NOT NULL,
    parent_step_id CHAR(36) NULL,
    branch VARCHAR(10) NULL,
    step_type VARCHAR(100) NOT NULL,
    step_config JSON NOT NULL,
    position INT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX idx_automation_steps_automation_id (automation_id, position),
    INDEX idx_automation_steps_parent (parent_step_id),

    CONSTRAINT chk_automation_steps_branch
        CHECK (branch IN ('yes', 'no') OR branch IS NULL),

    CONSTRAINT fk_automation_steps_automation
        FOREIGN KEY (automation_id) REFERENCES automations(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_automation_steps_parent
        FOREIGN KEY (parent_step_id) REFERENCES automation_steps(id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- AUTOMATION_LOGS
CREATE TABLE IF NOT EXISTS automation_logs (
    id CHAR(36) NOT NULL PRIMARY KEY,
    automation_id CHAR(36) NOT NULL,
    user_id CHAR(36) NOT NULL,
    contact_id CHAR(36) NULL,
    trigger_event VARCHAR(255) NOT NULL,
    steps_executed JSON NOT NULL,
    status VARCHAR(20) NOT NULL,
    error_message TEXT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX idx_automation_logs_automation (automation_id, created_at),
    INDEX idx_automation_logs_user (user_id),

    CONSTRAINT chk_automation_logs_status
        CHECK (status IN ('success', 'partial', 'failed')),

    CONSTRAINT fk_automation_logs_automation
        FOREIGN KEY (automation_id) REFERENCES automations(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_automation_logs_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_automation_logs_contact
        FOREIGN KEY (contact_id) REFERENCES contacts(id)
        ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- AUTOMATION_PENDING_EXECUTIONS
CREATE TABLE IF NOT EXISTS automation_pending_executions (
    id CHAR(36) NOT NULL PRIMARY KEY,
    automation_id CHAR(36) NOT NULL,
    user_id CHAR(36) NOT NULL,
    contact_id CHAR(36) NULL,
    log_id CHAR(36) NULL,
    parent_step_id CHAR(36) NULL,
    branch VARCHAR(10) NULL,
    next_step_position INT NOT NULL,
    context JSON NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    run_at DATETIME(3) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX idx_automation_pending_due (status, run_at),

    CONSTRAINT chk_automation_pending_branch
        CHECK (branch IN ('yes', 'no') OR branch IS NULL),

    CONSTRAINT chk_automation_pending_status
        CHECK (status IN ('pending', 'running', 'done', 'failed')),

    CONSTRAINT fk_automation_pending_automation
        FOREIGN KEY (automation_id) REFERENCES automations(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_automation_pending_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_automation_pending_contact
        FOREIGN KEY (contact_id) REFERENCES contacts(id)
        ON DELETE SET NULL,

    CONSTRAINT fk_automation_pending_log
        FOREIGN KEY (log_id) REFERENCES automation_logs(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_automation_pending_parent_step
        FOREIGN KEY (parent_step_id) REFERENCES automation_steps(id)
        ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;