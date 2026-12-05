-- Audit against the uploaded PostgreSQL migrations 020-042.
-- Missing MySQL schema items identified from the uploaded MySQL migration files:
-- accounts.default_currency (PG 021)
-- contacts.phone_normalized + account/normalized-phone unique index (PG 022)
-- account-scoped dispatch indexes (PG 020)
-- broadcasts.delivery_locked_at (PG 038)
-- Idempotent and non-destructive. Duplicate rows are NOT deleted automatically.
SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='accounts' AND COLUMN_NAME='default_currency'),
  'SELECT ''accounts.default_currency already exists'' AS migration_note',
  'ALTER TABLE `accounts` ADD COLUMN `default_currency` CHAR(3) NOT NULL DEFAULT ''USD'''
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='contacts' AND COLUMN_NAME='phone_normalized'),
  'SELECT ''contacts.phone_normalized already exists'' AS migration_note',
  'ALTER TABLE `contacts` ADD COLUMN `phone_normalized` VARCHAR(64) GENERATED ALWAYS AS (NULLIF(REGEXP_REPLACE(`phone`, ''[^0-9]'', ''''), '''')) STORED'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='broadcasts' AND COLUMN_NAME='delivery_locked_at'),
  'SELECT ''broadcasts.delivery_locked_at already exists'' AS migration_note',
  'ALTER TABLE `broadcasts` ADD COLUMN `delivery_locked_at` DATETIME(3) NULL'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='automations')
  AND NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='automations' AND INDEX_NAME='idx_automations_account_active_trigger'),
  'CREATE INDEX idx_automations_account_active_trigger ON automations (account_id, trigger_type, is_active)',
  'SELECT ''idx_automations_account_active_trigger exists, table missing, or duplicate data requires review'' AS migration_note'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='flows')
  AND NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='flows' AND INDEX_NAME='idx_flows_account_active'),
  'CREATE INDEX idx_flows_account_active ON flows (account_id, status)',
  'SELECT ''idx_flows_account_active exists, table missing, or duplicate data requires review'' AS migration_note'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='contacts')
  AND NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='contacts' AND INDEX_NAME='idx_contacts_account_phone_normalized') AND (NOT EXISTS (SELECT 1 FROM contacts WHERE phone_normalized IS NOT NULL GROUP BY account_id, phone_normalized HAVING COUNT(*) > 1)),
  'CREATE UNIQUE INDEX idx_contacts_account_phone_normalized ON contacts (account_id, phone_normalized)',
  'SELECT ''idx_contacts_account_phone_normalized exists, table missing, or duplicate data requires review'' AS migration_note'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
SELECT '043 schema audit additions checked; inspect any index skip notes and run duplicate queries before continuing' AS migration_note;
