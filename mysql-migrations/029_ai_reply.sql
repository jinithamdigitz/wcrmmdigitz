-- AI tables/columns mostly covered by migration 023.
SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='ai_configs' AND COLUMN_NAME='handoff_agent_id'),
  'SELECT ''ai_configs.handoff_agent_id already exists'' AS migration_note',
  'ALTER TABLE `ai_configs` ADD COLUMN `handoff_agent_id` CHAR(36) NULL'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='conversations' AND COLUMN_NAME='ai_autoreply_disabled'),
  'SELECT ''conversations.ai_autoreply_disabled already exists'' AS migration_note',
  'ALTER TABLE `conversations` ADD COLUMN `ai_autoreply_disabled` TINYINT(1) NOT NULL DEFAULT 0'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='conversations' AND COLUMN_NAME='ai_reply_count'),
  'SELECT ''conversations.ai_reply_count already exists'' AS migration_note',
  'ALTER TABLE `conversations` ADD COLUMN `ai_reply_count` INT NOT NULL DEFAULT 0'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
