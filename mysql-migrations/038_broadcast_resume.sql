-- Add resumable broadcast columns/index if absent.
SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='broadcast_recipients' AND COLUMN_NAME='template_params'),
  'SELECT ''broadcast_recipients.template_params already exists'' AS migration_note',
  'ALTER TABLE `broadcast_recipients` ADD COLUMN `template_params` JSON NULL'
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
  EXISTS (SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='broadcast_recipients') AND NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='broadcast_recipients' AND INDEX_NAME='idx_broadcast_recipients_broadcast_status'),
  'CREATE INDEX idx_broadcast_recipients_broadcast_status ON broadcast_recipients (broadcast_id, status)',
  'SELECT ''idx_broadcast_recipients_broadcast_status exists, table missing, or duplicates need review'' AS migration_note'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
