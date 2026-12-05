ALTER TABLE messages
  ADD COLUMN media_type VARCHAR(255) NULL,
  ADD COLUMN error_code INT NULL,
  ADD COLUMN error_title VARCHAR(255) NULL,
  ADD COLUMN error_details TEXT NULL;

CREATE UNIQUE INDEX idx_messages_conversation_message_id
  ON messages (conversation_id, message_id);
