-- Safe repair for the broadcast delivery claim schema.
-- Idempotent: checks information_schema before every column, index, and constraint change.

CREATE TABLE IF NOT EXISTS migration_ledger (
  migration_name VARCHAR(255) NOT NULL,
  checksum CHAR(64) NOT NULL,
  applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  verified_at DATETIME(3) NULL,
  verification_notes VARCHAR(1000) NULL,
  PRIMARY KEY (migration_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='broadcasts' AND COLUMN_NAME='delivery_locked_at'),
  'SELECT ''broadcasts.delivery_locked_at already exists'' AS migration_note',
  'ALTER TABLE `broadcasts` ADD COLUMN `delivery_locked_at` DATETIME(3) NULL'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='broadcasts' AND COLUMN_NAME='delivery_lock_token'),
  'SELECT ''broadcasts.delivery_lock_token already exists'' AS migration_note',
  'ALTER TABLE `broadcasts` ADD COLUMN `delivery_lock_token` CHAR(36) NULL'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='broadcasts' AND INDEX_NAME='idx_broadcasts_account_delivery_lock'),
  'SELECT ''idx_broadcasts_account_delivery_lock already exists'' AS migration_note',
  'CREATE INDEX `idx_broadcasts_account_delivery_lock` ON `broadcasts` (`account_id`, `delivery_locked_at`)'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='broadcast_recipients' AND COLUMN_NAME='delivery_attempt_id'),
  'SELECT ''broadcast_recipients.delivery_attempt_id already exists'' AS migration_note',
  'ALTER TABLE `broadcast_recipients` ADD COLUMN `delivery_attempt_id` CHAR(36) NULL'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='broadcast_recipients' AND COLUMN_NAME='delivery_started_at'),
  'SELECT ''broadcast_recipients.delivery_started_at already exists'' AS migration_note',
  'ALTER TABLE `broadcast_recipients` ADD COLUMN `delivery_started_at` DATETIME(3) NULL'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @has_status_check = EXISTS (
  SELECT 1 FROM information_schema.TABLE_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA=DATABASE()
    AND TABLE_NAME='broadcast_recipients'
    AND CONSTRAINT_TYPE='CHECK'
    AND CONSTRAINT_NAME='chk_broadcast_recipient_status'
);
SET @allows_sending = EXISTS (
  SELECT 1 FROM information_schema.CHECK_CONSTRAINTS cc
  JOIN information_schema.TABLE_CONSTRAINTS tc
    ON tc.CONSTRAINT_SCHEMA=cc.CONSTRAINT_SCHEMA
   AND tc.CONSTRAINT_NAME=cc.CONSTRAINT_NAME
  WHERE cc.CONSTRAINT_SCHEMA=DATABASE()
    AND tc.TABLE_NAME='broadcast_recipients'
    AND tc.CONSTRAINT_TYPE='CHECK'
    AND tc.CONSTRAINT_NAME='chk_broadcast_recipient_status'
    AND cc.CHECK_CLAUSE LIKE '%sending%'
);
SET @ddl = IF(
  @allows_sending,
  'SELECT ''broadcast recipient sending status is already allowed'' AS migration_note',
  IF(
    @has_status_check,
    'ALTER TABLE `broadcast_recipients` DROP CHECK `chk_broadcast_recipient_status`, ADD CONSTRAINT `chk_broadcast_recipient_status` CHECK (`status` IN (''pending'',''sending'',''sent'',''delivered'',''read'',''replied'',''failed''))',
    'ALTER TABLE `broadcast_recipients` ADD CONSTRAINT `chk_broadcast_recipient_status` CHECK (`status` IN (''pending'',''sending'',''sent'',''delivered'',''read'',''replied'',''failed''))'
  )
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
