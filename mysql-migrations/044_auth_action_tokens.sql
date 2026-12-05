CREATE TABLE IF NOT EXISTS auth_action_tokens (
    id CHAR(36) NOT NULL,
    user_id CHAR(36) NOT NULL,
    token_hash CHAR(64) NOT NULL,
    expires_at DATETIME(3) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (id),
    UNIQUE KEY uq_auth_action_tokens_hash (token_hash),
    KEY idx_auth_action_tokens_user (user_id),
    KEY idx_auth_action_tokens_expiry (expires_at),

    CONSTRAINT fk_auth_action_tokens_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS auth_email_changes (
    id CHAR(36) NOT NULL,
    user_id CHAR(36) NOT NULL,
    pending_email VARCHAR(255) NOT NULL,
    old_token_hash CHAR(64) NOT NULL,
    new_token_hash CHAR(64) NOT NULL,
    old_confirmed_at DATETIME(3) NULL,
    new_confirmed_at DATETIME(3) NULL,
    expires_at DATETIME(3) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (id),
    UNIQUE KEY uq_auth_email_changes_old_token (old_token_hash),
    UNIQUE KEY uq_auth_email_changes_new_token (new_token_hash),
    KEY idx_auth_email_changes_user (user_id),
    KEY idx_auth_email_changes_email (pending_email),
    KEY idx_auth_email_changes_expiry (expires_at),

    CONSTRAINT fk_auth_email_changes_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
