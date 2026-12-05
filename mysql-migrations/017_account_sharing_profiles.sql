-- Migration 017 Part 2: Profile Account Fields

ALTER TABLE profiles
    ADD COLUMN account_id CHAR(36) NULL,
    ADD COLUMN account_role ENUM('owner', 'admin', 'agent', 'viewer') NULL,
    ADD INDEX idx_profiles_account_role (account_id, account_role),
    ADD CONSTRAINT fk_profiles_account
        FOREIGN KEY (account_id) REFERENCES accounts(id)
        ON DELETE CASCADE;
