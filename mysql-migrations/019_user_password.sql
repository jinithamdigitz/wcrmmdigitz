-- Migration 019: MySQL Authentication Password Hash

ALTER TABLE users
    ADD COLUMN password_hash VARCHAR(255) NULL;