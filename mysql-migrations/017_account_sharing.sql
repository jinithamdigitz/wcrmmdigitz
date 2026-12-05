-- Migration 017: Account Sharing - Part 1
-- Creates account and invitation tables.
-- Application-level permission enforcement will be implemented separately.

CREATE TABLE IF NOT EXISTS accounts (
    id CHAR(36) NOT NULL,
    name VARCHAR(255) NOT NULL,
    owner_user_id CHAR(36) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY idx_accounts_one_per_owner (owner_user_id),
    CONSTRAINT fk_accounts_owner
        FOREIGN KEY (owner_user_id) REFERENCES users(id)
        ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS account_invitations (
    id CHAR(36) NOT NULL,
    account_id CHAR(36) NOT NULL,
    token_hash VARCHAR(255) NOT NULL,
    role ENUM('admin', 'agent', 'viewer') NOT NULL,
    created_by_user_id CHAR(36) NULL,
    label VARCHAR(255) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    expires_at DATETIME(3) NOT NULL,
    accepted_at DATETIME(3) NULL,
    accepted_by_user_id CHAR(36) NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_account_invitations_token_hash (token_hash),
    KEY idx_account_invitations_account_pending (account_id, expires_at, accepted_at),
    CONSTRAINT fk_account_invitations_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
    CONSTRAINT fk_account_invitations_created_by
        FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT fk_account_invitations_accepted_by
        FOREIGN KEY (accepted_by_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
