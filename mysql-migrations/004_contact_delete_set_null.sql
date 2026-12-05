USE wcrm;

-- ============================================================
-- Allow contact deletion without deleting history
-- ============================================================

ALTER TABLE broadcast_recipients
    DROP FOREIGN KEY fk_broadcast_recipients_contact;

ALTER TABLE broadcast_recipients
    MODIFY contact_id CHAR(36) NULL;

ALTER TABLE broadcast_recipients
    ADD CONSTRAINT fk_broadcast_recipients_contact
    FOREIGN KEY (contact_id)
    REFERENCES contacts(id)
    ON DELETE SET NULL;

ALTER TABLE deals
    DROP FOREIGN KEY fk_deals_contact;

ALTER TABLE deals
    MODIFY contact_id CHAR(36) NULL;

ALTER TABLE deals
    ADD CONSTRAINT fk_deals_contact
    FOREIGN KEY (contact_id)
    REFERENCES contacts(id)
    ON DELETE SET NULL;