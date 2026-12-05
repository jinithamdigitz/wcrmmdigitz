-- Broadcast resume leases and recipient-level delivery claims.
-- A recipient left in "sending" is intentionally not auto-retried: Meta may
-- have accepted the request before the process failed, so retrying could
-- deliver a duplicate message.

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
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='broadcast_recipients' AND COLUMN_NAME='template_params'),
  'SELECT ''broadcast_recipients.template_params already exists'' AS migration_note',
  'ALTER TABLE `broadcast_recipients` ADD COLUMN `template_params` JSON NULL'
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

SET @has_broadcast_recipient_status_check = EXISTS (
    SELECT 1
    FROM information_schema.TABLE_CONSTRAINTS tc
    JOIN information_schema.CHECK_CONSTRAINTS cc
      ON cc.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA
     AND cc.CONSTRAINT_NAME = tc.CONSTRAINT_NAME
    WHERE tc.CONSTRAINT_SCHEMA = DATABASE()
      AND tc.TABLE_NAME = 'broadcast_recipients'
      AND tc.CONSTRAINT_TYPE = 'CHECK'
      AND tc.CONSTRAINT_NAME = 'chk_broadcast_recipient_status'
  );
SET @broadcast_recipient_check_allows_sending = EXISTS (
    SELECT 1
    FROM information_schema.TABLE_CONSTRAINTS tc
    JOIN information_schema.CHECK_CONSTRAINTS cc
      ON cc.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA
     AND cc.CONSTRAINT_NAME = tc.CONSTRAINT_NAME
    WHERE tc.CONSTRAINT_SCHEMA = DATABASE()
      AND tc.TABLE_NAME = 'broadcast_recipients'
      AND tc.CONSTRAINT_TYPE = 'CHECK'
      AND tc.CONSTRAINT_NAME = 'chk_broadcast_recipient_status'
      AND cc.CHECK_CLAUSE LIKE '%sending%'
  );
SET @ddl = IF(
  @broadcast_recipient_check_allows_sending,
  'SELECT ''broadcast recipient sending status is already allowed'' AS migration_note',
  IF(
    @has_broadcast_recipient_status_check,
    'ALTER TABLE `broadcast_recipients` DROP CHECK `chk_broadcast_recipient_status`, ADD CONSTRAINT `chk_broadcast_recipient_status` CHECK (`status` IN (''pending'',''sending'',''sent'',''delivered'',''read'',''replied'',''failed''))',
    'ALTER TABLE `broadcast_recipients` ADD CONSTRAINT `chk_broadcast_recipient_status` CHECK (`status` IN (''pending'',''sending'',''sent'',''delivered'',''read'',''replied'',''failed''))'
  )
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
