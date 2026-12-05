-- MySQL equivalent of upstream Supabase migration 042_message_failure_reason.
-- Idempotent: add the columns only if absent.
SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='messages' AND COLUMN_NAME='error_code'),
  'SELECT ''messages.error_code already exists'' AS migration_note',
  'ALTER TABLE `messages` ADD COLUMN `error_code` INT NULL'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='messages' AND COLUMN_NAME='error_title'),
  'SELECT ''messages.error_title already exists'' AS migration_note',
  'ALTER TABLE `messages` ADD COLUMN `error_title` TEXT NULL'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='messages' AND COLUMN_NAME='error_details'),
  'SELECT ''messages.error_details already exists'' AS migration_note',
  'ALTER TABLE `messages` ADD COLUMN `error_details` TEXT NULL'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
