-- mirror_inbound_media already covered by migration 023; add missing media_type column.
SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='messages' AND COLUMN_NAME='media_type'),
  'SELECT ''messages.media_type already exists'' AS migration_note',
  'ALTER TABLE `messages` ADD COLUMN `media_type` VARCHAR(255) NULL'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
