CREATE TABLE IF NOT EXISTS account_menu_visibility (
    account_id CHAR(36) NOT NULL,
    role ENUM('owner', 'admin', 'agent', 'viewer') NOT NULL,
    menu_key VARCHAR(255) NOT NULL,
    is_visible TINYINT(1) NOT NULL DEFAULT 1,
    updated_by_user_id CHAR(36) NULL,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
        ON UPDATE CURRENT_TIMESTAMP(3),

    PRIMARY KEY (account_id, role, menu_key),
    KEY idx_account_menu_visibility_role (account_id, role),

    CONSTRAINT fk_account_menu_visibility_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
    CONSTRAINT fk_account_menu_visibility_updated_by
        FOREIGN KEY (updated_by_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
