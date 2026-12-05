-- MySQL conversion migration for Supabase migrations 023-042.
-- Target: MySQL 8.4, database wcrm.
-- Run once against the MySQL conversion copy only.
-- PostgreSQL RLS, triggers, RPCs, Supabase Storage, and pgvector are NOT portable SQL;
-- equivalent application-layer behavior/storage must be implemented separately.

-- 023 / 039: inbound media setting.
ALTER TABLE whatsapp_config
  ADD COLUMN mirror_inbound_media TINYINT(1) NOT NULL DEFAULT 1;

-- 027: notifications. Notification creation on assignment must be implemented in app code.
CREATE TABLE notifications (
  id CHAR(36) NOT NULL PRIMARY KEY,
  account_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  type VARCHAR(100) NOT NULL DEFAULT 'conversation_assigned',
  conversation_id CHAR(36) NULL,
  contact_id CHAR(36) NULL,
  actor_user_id CHAR(36) NULL,
  title VARCHAR(255) NOT NULL,
  body TEXT NULL,
  read_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_notifications_user_created (user_id, created_at),
  INDEX idx_notifications_user_unread (user_id, read_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 028: outbound webhooks. Store secret encrypted by the application.
CREATE TABLE webhook_endpoints (
  id CHAR(36) NOT NULL PRIMARY KEY,
  account_id CHAR(36) NOT NULL,
  created_by CHAR(36) NULL,
  url TEXT NOT NULL,
  secret TEXT NOT NULL,
  events JSON NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  last_delivery_at DATETIME(3) NULL,
  failure_count INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_webhook_endpoints_account_id (account_id),
  INDEX idx_webhook_endpoints_account_active (account_id, is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 029 / 030 / 033: AI configuration and conversation controls.
CREATE TABLE ai_configs (
  id CHAR(36) NOT NULL PRIMARY KEY,
  account_id CHAR(36) NOT NULL,
  created_by CHAR(36) NULL,
  provider VARCHAR(30) NOT NULL,
  model VARCHAR(255) NOT NULL,
  api_key TEXT NOT NULL,
  system_prompt TEXT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 0,
  auto_reply_enabled TINYINT(1) NOT NULL DEFAULT 0,
  auto_reply_max_per_conversation INT NOT NULL DEFAULT 3,
  embeddings_api_key TEXT NULL,
  handoff_agent_id CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_ai_configs_account_id (account_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE conversations
  ADD COLUMN ai_autoreply_disabled TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN ai_reply_count INT NOT NULL DEFAULT 0,
  ADD COLUMN ai_handoff_summary TEXT NULL;

ALTER TABLE messages
  ADD COLUMN ai_generated TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN interactive_payload JSON NULL;

-- 030: AI knowledge base.
-- Embeddings are retained as JSON/text; semantic vector search must be handled by
-- the application or a separate vector database. MySQL FULLTEXT provides lexical search.
CREATE TABLE ai_knowledge_documents (
  id CHAR(36) NOT NULL PRIMARY KEY,
  account_id CHAR(36) NOT NULL,
  created_by CHAR(36) NULL,
  title VARCHAR(500) NOT NULL,
  content LONGTEXT NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_ai_knowledge_documents_account (account_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE ai_knowledge_chunks (
  id CHAR(36) NOT NULL PRIMARY KEY,
  document_id CHAR(36) NOT NULL,
  account_id CHAR(36) NOT NULL,
  chunk_index INT NOT NULL DEFAULT 0,
  content LONGTEXT NOT NULL,
  embedding LONGTEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_ai_knowledge_chunks_account (account_id),
  INDEX idx_ai_knowledge_chunks_document (document_id),
  FULLTEXT KEY ft_ai_knowledge_chunks_content (content)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE ai_usage_log (
  id CHAR(36) NOT NULL PRIMARY KEY,
  account_id CHAR(36) NOT NULL,
  conversation_id CHAR(36) NULL,
  mode VARCHAR(30) NOT NULL,
  provider VARCHAR(30) NOT NULL,
  model VARCHAR(255) NOT NULL,
  prompt_tokens INT NOT NULL DEFAULT 0,
  completion_tokens INT NOT NULL DEFAULT 0,
  total_tokens INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_ai_usage_log_account_created (account_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 024: team presence. Offline is derived from last_seen_at being stale.
CREATE TABLE member_presence (
  user_id CHAR(36) NOT NULL PRIMARY KEY,
  account_id CHAR(36) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'online',
  last_seen_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_member_presence_account (account_id),
  INDEX idx_member_presence_last_seen (last_seen_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 035: reusable quick replies.
CREATE TABLE quick_replies (
  id CHAR(36) NOT NULL PRIMARY KEY,
  account_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  title VARCHAR(255) NOT NULL,
  kind VARCHAR(30) NOT NULL DEFAULT 'text',
  content_text TEXT NULL,
  interactive_payload JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_quick_replies_account (account_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 038: resumeable broadcasts.
ALTER TABLE broadcast_recipients
  ADD COLUMN template_params JSON NULL;
