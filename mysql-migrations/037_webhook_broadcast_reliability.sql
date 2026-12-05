-- Add inbound message idempotency index only if duplicates are absent. Atomic unread_count increment belongs in app code.
SET @ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='messages') AND NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='messages' AND INDEX_NAME='idx_messages_conversation_message_id') AND (NOT EXISTS (SELECT 1 FROM messages WHERE message_id IS NOT NULL GROUP BY conversation_id, message_id HAVING COUNT(*) > 1)),
  'CREATE UNIQUE INDEX idx_messages_conversation_message_id ON messages (conversation_id, message_id)',
  'SELECT ''idx_messages_conversation_message_id exists, table missing, or duplicates need review'' AS migration_note'
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
