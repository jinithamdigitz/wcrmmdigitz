CREATE TABLE tasks (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    title VARCHAR(255) NOT NULL,
    description TEXT NULL,
    image VARCHAR(500) NULL,

    project_id BIGINT UNSIGNED NULL,
    status_id BIGINT UNSIGNED NULL,
    assigned_to CHAR(36) NULL,

    priority ENUM('low', 'medium', 'high', 'urgent')
        DEFAULT 'medium',

    start_date DATE NULL,
    due_date DATE NULL,
    completed_at DATETIME NULL,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    INDEX idx_project_id (project_id),
    INDEX idx_status_id (status_id),
    INDEX idx_assigned_to (assigned_to),
    INDEX idx_due_date (due_date)
);