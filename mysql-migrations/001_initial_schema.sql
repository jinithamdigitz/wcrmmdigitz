CREATE DATABASE IF NOT EXISTS wcrm
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE wcrm;

-- ============================================================
-- USERS
-- Replacement for Supabase auth.users
-- ============================================================

CREATE TABLE IF NOT EXISTS users (
    id CHAR(36) NOT NULL PRIMARY KEY,
    email VARCHAR(255) NOT NULL,
    full_name VARCHAR(255) DEFAULT NULL,
    raw_user_meta_data JSON DEFAULT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB;

-- ============================================================
-- PROFILES
-- ============================================================

CREATE TABLE IF NOT EXISTS profiles (
    id CHAR(36) NOT NULL PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    full_name TEXT NOT NULL,
    email VARCHAR(255) NOT NULL,
    avatar_url TEXT DEFAULT NULL,
    role VARCHAR(100) DEFAULT 'user',
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE KEY uq_profiles_user_id (user_id),

    CONSTRAINT fk_profiles_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================================
-- CONTACTS
-- ============================================================

CREATE TABLE IF NOT EXISTS contacts (
    id CHAR(36) NOT NULL PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    phone VARCHAR(255) NOT NULL,
    name VARCHAR(255) DEFAULT NULL,
    email VARCHAR(255) DEFAULT NULL,
    company VARCHAR(255) DEFAULT NULL,
    avatar_url TEXT DEFAULT NULL,
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),

    INDEX idx_contacts_user_id (user_id),
    INDEX idx_contacts_phone (phone),

    CONSTRAINT fk_contacts_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================================
-- TAGS
-- ============================================================

CREATE TABLE IF NOT EXISTS tags (
    id CHAR(36) NOT NULL PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    name VARCHAR(255) NOT NULL,
    color VARCHAR(50) NOT NULL DEFAULT '#3b82f6',
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),

    CONSTRAINT fk_tags_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================================
-- CONTACT_TAGS
-- ============================================================

CREATE TABLE IF NOT EXISTS contact_tags (
    id CHAR(36) NOT NULL PRIMARY KEY,
    contact_id CHAR(36) NOT NULL,
    tag_id CHAR(36) NOT NULL,
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE KEY uq_contact_tag (contact_id, tag_id),
    INDEX idx_contact_tags_contact (contact_id),
    INDEX idx_contact_tags_tag (tag_id),

    CONSTRAINT fk_contact_tags_contact
        FOREIGN KEY (contact_id) REFERENCES contacts(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_contact_tags_tag
        FOREIGN KEY (tag_id) REFERENCES tags(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================================
-- CUSTOM_FIELDS
-- ============================================================

CREATE TABLE IF NOT EXISTS custom_fields (
    id CHAR(36) NOT NULL PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    field_name VARCHAR(255) NOT NULL,
    field_type VARCHAR(100) NOT NULL DEFAULT 'text',
    field_options JSON DEFAULT NULL,
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),

    CONSTRAINT fk_custom_fields_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================================
-- CONTACT_CUSTOM_VALUES
-- ============================================================

CREATE TABLE IF NOT EXISTS contact_custom_values (
    id CHAR(36) NOT NULL PRIMARY KEY,
    contact_id CHAR(36) NOT NULL,
    custom_field_id CHAR(36) NOT NULL,
    value TEXT DEFAULT NULL,
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE KEY uq_contact_custom_field (contact_id, custom_field_id),

    CONSTRAINT fk_custom_values_contact
        FOREIGN KEY (contact_id) REFERENCES contacts(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_custom_values_field
        FOREIGN KEY (custom_field_id) REFERENCES custom_fields(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================================
-- CONTACT_NOTES
-- ============================================================

CREATE TABLE IF NOT EXISTS contact_notes (
    id CHAR(36) NOT NULL PRIMARY KEY,
    contact_id CHAR(36) NOT NULL,
    user_id CHAR(36) NOT NULL,
    note_text TEXT NOT NULL,
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),

    CONSTRAINT fk_contact_notes_contact
        FOREIGN KEY (contact_id) REFERENCES contacts(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_contact_notes_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================================
-- CONVERSATIONS
-- ============================================================

CREATE TABLE IF NOT EXISTS conversations (
    id CHAR(36) NOT NULL PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    contact_id CHAR(36) NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'open',
    assigned_agent_id CHAR(36) DEFAULT NULL,
    last_message_text TEXT DEFAULT NULL,
    last_message_at DATETIME(3) DEFAULT NULL,
    unread_count INT NOT NULL DEFAULT 0,
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),

    INDEX idx_conversations_user_id (user_id),
    INDEX idx_conversations_contact_id (contact_id),

    CONSTRAINT chk_conversation_status
        CHECK (status IN ('open','pending','closed')),

    CONSTRAINT fk_conversations_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_conversations_contact
        FOREIGN KEY (contact_id) REFERENCES contacts(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================================
-- MESSAGES
-- ============================================================

CREATE TABLE IF NOT EXISTS messages (
    id CHAR(36) NOT NULL PRIMARY KEY,
    conversation_id CHAR(36) NOT NULL,
    sender_type VARCHAR(50) NOT NULL,
    sender_id CHAR(36) DEFAULT NULL,
    content_type VARCHAR(50) NOT NULL DEFAULT 'text',
    content_text TEXT DEFAULT NULL,
    media_url TEXT DEFAULT NULL,
    template_name VARCHAR(255) DEFAULT NULL,
    message_id VARCHAR(255) DEFAULT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'sent',
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),

    INDEX idx_messages_conversation (conversation_id),
    INDEX idx_messages_message_id (message_id),

    CONSTRAINT chk_messages_sender_type
        CHECK (sender_type IN ('customer','agent','bot')),

    CONSTRAINT chk_messages_content_type
        CHECK (
            content_type IN
            ('text','image','document','audio','video','location','template')
        ),

    CONSTRAINT chk_messages_status
        CHECK (
            status IN
            ('sending','sent','delivered','read','failed')
        ),

    CONSTRAINT fk_messages_conversation
        FOREIGN KEY (conversation_id) REFERENCES conversations(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================================
-- WHATSAPP_CONFIG
-- ============================================================

CREATE TABLE IF NOT EXISTS whatsapp_config (
    id CHAR(36) NOT NULL PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    phone_number_id VARCHAR(255) NOT NULL,
    waba_id VARCHAR(255) DEFAULT NULL,
    access_token TEXT NOT NULL,
    verify_token TEXT DEFAULT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'disconnected',
    connected_at DATETIME(3) DEFAULT NULL,
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE KEY uq_whatsapp_config_user (user_id),

    CONSTRAINT chk_whatsapp_status
        CHECK (status IN ('connected','disconnected')),

    CONSTRAINT fk_whatsapp_config_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================================
-- MESSAGE_TEMPLATES
-- ============================================================

CREATE TABLE IF NOT EXISTS message_templates (
    id CHAR(36) NOT NULL PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    name VARCHAR(255) NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT 'Marketing',
    language VARCHAR(50) DEFAULT 'en_US',
    header_type VARCHAR(50) DEFAULT NULL,
    header_content TEXT DEFAULT NULL,
    body_text TEXT NOT NULL,
    footer_text TEXT DEFAULT NULL,
    buttons JSON DEFAULT NULL,
    status VARCHAR(50) DEFAULT 'Draft',
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),

    CONSTRAINT chk_template_category
        CHECK (category IN ('Marketing','Utility','Authentication')),

    CONSTRAINT chk_template_header
        CHECK (
            header_type IS NULL OR
            header_type IN ('text','image','video','document')
        ),

    CONSTRAINT chk_template_status
        CHECK (
            status IN ('Draft','Pending','Approved','Rejected')
        ),

    CONSTRAINT fk_templates_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================================
-- PIPELINES
-- ============================================================

CREATE TABLE IF NOT EXISTS pipelines (
    id CHAR(36) NOT NULL PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    name VARCHAR(255) NOT NULL,
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),

    CONSTRAINT fk_pipelines_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================================
-- PIPELINE_STAGES
-- ============================================================

CREATE TABLE IF NOT EXISTS pipeline_stages (
    id CHAR(36) NOT NULL PRIMARY KEY,
    pipeline_id CHAR(36) NOT NULL,
    name VARCHAR(255) NOT NULL,
    position INT NOT NULL DEFAULT 0,
    color VARCHAR(50) NOT NULL DEFAULT '#3b82f6',
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),

    INDEX idx_pipeline_stages_pipeline (pipeline_id),

    CONSTRAINT fk_pipeline_stages_pipeline
        FOREIGN KEY (pipeline_id) REFERENCES pipelines(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================================
-- DEALS
-- ============================================================

CREATE TABLE IF NOT EXISTS deals (
    id CHAR(36) NOT NULL PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    pipeline_id CHAR(36) NOT NULL,
    stage_id CHAR(36) NOT NULL,
    contact_id CHAR(36) NOT NULL,
    conversation_id CHAR(36) DEFAULT NULL,
    title VARCHAR(255) NOT NULL,
    value DECIMAL(12,2) NOT NULL DEFAULT 0,
    currency VARCHAR(10) DEFAULT 'USD',
    notes TEXT DEFAULT NULL,
    expected_close_date DATE DEFAULT NULL,
    status VARCHAR(50) DEFAULT 'active',
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),

    INDEX idx_deals_pipeline (pipeline_id),
    INDEX idx_deals_stage (stage_id),

    CONSTRAINT fk_deals_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_deals_pipeline
        FOREIGN KEY (pipeline_id) REFERENCES pipelines(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_deals_stage
        FOREIGN KEY (stage_id) REFERENCES pipeline_stages(id),

    CONSTRAINT fk_deals_contact
        FOREIGN KEY (contact_id) REFERENCES contacts(id),

    CONSTRAINT fk_deals_conversation
        FOREIGN KEY (conversation_id) REFERENCES conversations(id)
) ENGINE=InnoDB;

-- ============================================================
-- BROADCASTS
-- ============================================================

CREATE TABLE IF NOT EXISTS broadcasts (
    id CHAR(36) NOT NULL PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    name VARCHAR(255) NOT NULL,
    template_name VARCHAR(255) NOT NULL,
    template_language VARCHAR(50) NOT NULL DEFAULT 'en_US',
    template_variables JSON DEFAULT NULL,
    audience_filter JSON DEFAULT NULL,
    scheduled_at DATETIME(3) DEFAULT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'draft',
    total_recipients INT NOT NULL DEFAULT 0,
    sent_count INT NOT NULL DEFAULT 0,
    delivered_count INT NOT NULL DEFAULT 0,
    read_count INT NOT NULL DEFAULT 0,
    replied_count INT NOT NULL DEFAULT 0,
    failed_count INT NOT NULL DEFAULT 0,
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),

    CONSTRAINT chk_broadcast_status
        CHECK (
            status IN ('draft','scheduled','sending','sent','failed')
        ),

    CONSTRAINT fk_broadcasts_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================================
-- BROADCAST_RECIPIENTS
-- ============================================================

CREATE TABLE IF NOT EXISTS broadcast_recipients (
    id CHAR(36) NOT NULL PRIMARY KEY,
    broadcast_id CHAR(36) NOT NULL,
    contact_id CHAR(36) NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'pending',
    sent_at DATETIME(3) DEFAULT NULL,
    delivered_at DATETIME(3) DEFAULT NULL,
    read_at DATETIME(3) DEFAULT NULL,
    replied_at DATETIME(3) DEFAULT NULL,
    error_message TEXT DEFAULT NULL,
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),

    INDEX idx_broadcast_recipients_broadcast (broadcast_id),

    CONSTRAINT chk_broadcast_recipient_status
        CHECK (
            status IN
            ('pending','sent','delivered','read','replied','failed')
        ),

    CONSTRAINT fk_broadcast_recipients_broadcast
        FOREIGN KEY (broadcast_id) REFERENCES broadcasts(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_broadcast_recipients_contact
        FOREIGN KEY (contact_id) REFERENCES contacts(id)
) ENGINE=InnoDB;

-- ============================================================
-- UPDATED_AT TRIGGERS
-- ============================================================

DROP TRIGGER IF EXISTS set_updated_at_profiles;
DROP TRIGGER IF EXISTS set_updated_at_contacts;
DROP TRIGGER IF EXISTS set_updated_at_conversations;
DROP TRIGGER IF EXISTS set_updated_at_whatsapp_config;
DROP TRIGGER IF EXISTS set_updated_at_message_templates;
DROP TRIGGER IF EXISTS set_updated_at_deals;
DROP TRIGGER IF EXISTS set_updated_at_broadcasts;

DELIMITER $$

CREATE TRIGGER set_updated_at_profiles
BEFORE UPDATE ON profiles
FOR EACH ROW
BEGIN
    SET NEW.updated_at = CURRENT_TIMESTAMP(3);
END$$

CREATE TRIGGER set_updated_at_contacts
BEFORE UPDATE ON contacts
FOR EACH ROW
BEGIN
    SET NEW.updated_at = CURRENT_TIMESTAMP(3);
END$$

CREATE TRIGGER set_updated_at_conversations
BEFORE UPDATE ON conversations
FOR EACH ROW
BEGIN
    SET NEW.updated_at = CURRENT_TIMESTAMP(3);
END$$

CREATE TRIGGER set_updated_at_whatsapp_config
BEFORE UPDATE ON whatsapp_config
FOR EACH ROW
BEGIN
    SET NEW.updated_at = CURRENT_TIMESTAMP(3);
END$$

CREATE TRIGGER set_updated_at_message_templates
BEFORE UPDATE ON message_templates
FOR EACH ROW
BEGIN
    SET NEW.updated_at = CURRENT_TIMESTAMP(3);
END$$

CREATE TRIGGER set_updated_at_deals
BEFORE UPDATE ON deals
FOR EACH ROW
BEGIN
    SET NEW.updated_at = CURRENT_TIMESTAMP(3);
END$$

CREATE TRIGGER set_updated_at_broadcasts
BEFORE UPDATE ON broadcasts
FOR EACH ROW
BEGIN
    SET NEW.updated_at = CURRENT_TIMESTAMP(3);
END$$

DELIMITER ;