ALTER TABLE contacts
  ADD COLUMN wa_user_id VARCHAR(255) NULL,
  ADD COLUMN wa_parent_user_id VARCHAR(255) NULL,
  ADD COLUMN wa_username VARCHAR(255) NULL;

CREATE UNIQUE INDEX idx_contacts_account_wa_user_id
  ON contacts (account_id, wa_user_id);
