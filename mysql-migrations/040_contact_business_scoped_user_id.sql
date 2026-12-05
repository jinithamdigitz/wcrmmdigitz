-- Add WhatsApp business-scoped identity fields; add unique index only if no duplicates exist.
SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='contacts' AND COLUMN_NAME='wa_user_id'),
  'SELECT ''contacts.wa_user_id already exists'' AS migration_note',
  'ALTER TABLE `contacts` ADD COLUMN `wa_user_id` VARCHAR(255) NULL'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='contacts' AND COLUMN_NAME='wa_parent_user_id'),
  'SELECT ''contacts.wa_parent_user_id already exists'' AS migration_note',
  'ALTER TABLE `contacts` ADD COLUMN `wa_parent_user_id` VARCHAR(255) NULL'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='contacts' AND COLUMN_NAME='wa_username'),
  'SELECT ''contacts.wa_username already exists'' AS migration_note',
  'ALTER TABLE `contacts` ADD COLUMN `wa_username` VARCHAR(255) NULL'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='contacts') AND NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='contacts' AND INDEX_NAME='idx_contacts_account_wa_user_id') AND (NOT EXISTS (SELECT 1 FROM contacts WHERE wa_user_id IS NOT NULL GROUP BY account_id, wa_user_id HAVING COUNT(*) > 1)),
  'CREATE UNIQUE INDEX idx_contacts_account_wa_user_id ON contacts (account_id, wa_user_id)',
  'SELECT ''idx_contacts_account_wa_user_id exists, table missing, or duplicates need review'' AS migration_note'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
