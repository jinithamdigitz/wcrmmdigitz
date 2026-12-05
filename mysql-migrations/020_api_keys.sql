-- Migration 020: Public API Keys for MySQL
-- Original reference: supabase/migrations/026_api_keys.sql

CREATE TABLE IF NOT EXISTS api_keys (
    id CHAR(36) NOT NULL,
    account_id CHAR(36) NOT NULL,
    created_by CHAR(36) NULL,
    name VARCHAR(255) NOT NULL,
    key_prefix VARCHAR(64) NOT NULL,
    key_hash CHAR(64) NOT NULL,
    scopes JSON NOT NULL,
    last_used_at DATETIME(3) NULL,
    expires_at DATETIME(3) NULL,
    revoked_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (id),
    UNIQUE KEY uq_api_keys_key_hash (key_hash),
    KEY api_keys_account_id_idx (account_id),
    KEY api_keys_created_by_idx (created_by),

    CONSTRAINT fk_api_keys_account
        FOREIGN KEY (account_id)
        REFERENCES accounts(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_api_keys_created_by
        FOREIGN KEY (created_by)
        REFERENCES users(id)
        ON DELETE SET NULL
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
