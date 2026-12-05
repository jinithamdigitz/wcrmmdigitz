-- Migration 017 Part 3: Add account_id to domain tables
-- Keep columns nullable until the account data is backfilled.

ALTER TABLE contacts
    ADD COLUMN account_id CHAR(36) NULL,
    ADD INDEX idx_contacts_account_id (account_id),
    ADD CONSTRAINT fk_contacts_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;

ALTER TABLE tags
    ADD COLUMN account_id CHAR(36) NULL,
    ADD INDEX idx_tags_account_id (account_id),
    ADD CONSTRAINT fk_tags_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;

ALTER TABLE custom_fields
    ADD COLUMN account_id CHAR(36) NULL,
    ADD INDEX idx_custom_fields_account_id (account_id),
    ADD CONSTRAINT fk_custom_fields_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;

ALTER TABLE contact_notes
    ADD COLUMN account_id CHAR(36) NULL,
    ADD INDEX idx_contact_notes_account_id (account_id),
    ADD CONSTRAINT fk_contact_notes_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;

ALTER TABLE conversations
    ADD COLUMN account_id CHAR(36) NULL,
    ADD INDEX idx_conversations_account_id (account_id),
    ADD CONSTRAINT fk_conversations_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;

ALTER TABLE whatsapp_config
    ADD COLUMN account_id CHAR(36) NULL,
    ADD INDEX idx_whatsapp_config_account_id (account_id),
    ADD CONSTRAINT fk_whatsapp_config_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;

ALTER TABLE message_templates
    ADD COLUMN account_id CHAR(36) NULL,
    ADD INDEX idx_message_templates_account_id (account_id),
    ADD CONSTRAINT fk_message_templates_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;

ALTER TABLE pipelines
    ADD COLUMN account_id CHAR(36) NULL,
    ADD INDEX idx_pipelines_account_id (account_id),
    ADD CONSTRAINT fk_pipelines_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;

ALTER TABLE deals
    ADD COLUMN account_id CHAR(36) NULL,
    ADD INDEX idx_deals_account_id (account_id),
    ADD CONSTRAINT fk_deals_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;

ALTER TABLE broadcasts
    ADD COLUMN account_id CHAR(36) NULL,
    ADD INDEX idx_broadcasts_account_id (account_id),
    ADD CONSTRAINT fk_broadcasts_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;

ALTER TABLE automations
    ADD COLUMN account_id CHAR(36) NULL,
    ADD INDEX idx_automations_account_id (account_id),
    ADD CONSTRAINT fk_automations_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;

ALTER TABLE automation_logs
    ADD COLUMN account_id CHAR(36) NULL,
    ADD INDEX idx_automation_logs_account_id (account_id),
    ADD CONSTRAINT fk_automation_logs_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;

ALTER TABLE automation_pending_executions
    ADD COLUMN account_id CHAR(36) NULL,
    ADD INDEX idx_automation_pending_executions_account_id (account_id),
    ADD CONSTRAINT fk_automation_pending_executions_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;

ALTER TABLE flows
    ADD COLUMN account_id CHAR(36) NULL,
    ADD INDEX idx_flows_account_id (account_id),
    ADD CONSTRAINT fk_flows_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;

ALTER TABLE flow_runs
    ADD COLUMN account_id CHAR(36) NULL,
    ADD INDEX idx_flow_runs_account_id (account_id),
    ADD CONSTRAINT fk_flow_runs_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;