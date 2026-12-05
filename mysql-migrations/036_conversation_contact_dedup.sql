-- Add uniqueness only if there are no duplicate (account_id,contact_id) pairs. If skipped, inspect README duplicate query.
SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='conversations') AND NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='conversations' AND INDEX_NAME='idx_conversations_account_contact') AND (NOT EXISTS (SELECT 1 FROM conversations GROUP BY account_id, contact_id HAVING COUNT(*) > 1)),
  'CREATE UNIQUE INDEX idx_conversations_account_contact ON conversations (account_id, contact_id)',
  'SELECT ''idx_conversations_account_contact exists, table missing, or duplicates need review'' AS migration_note'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
