-- Migration 011: Per-account beta feature flags

ALTER TABLE profiles
ADD COLUMN beta_features JSON NOT NULL DEFAULT (JSON_ARRAY());
