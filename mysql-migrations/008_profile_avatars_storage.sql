USE wcrm;

-- ============================================================
-- 008: Profile avatar storage configuration
-- Replaces Supabase bucket metadata with MySQL configuration.
-- Actual image files are stored by the application.
-- ============================================================

CREATE TABLE IF NOT EXISTS storage_buckets (
    id VARCHAR(100) NOT NULL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    is_public BOOLEAN NOT NULL DEFAULT TRUE,
    file_size_limit BIGINT UNSIGNED NOT NULL,
    allowed_mime_types JSON NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO storage_buckets (
    id,
    name,
    is_public,
    file_size_limit,
    allowed_mime_types
)
VALUES (
    'avatars',
    'avatars',
    TRUE,
    2097152,
    JSON_ARRAY(
        'image/png',
        'image/jpeg',
        'image/webp',
        'image/gif'
    )
)
ON DUPLICATE KEY UPDATE
    is_public = VALUES(is_public),
    file_size_limit = VALUES(file_size_limit),
    allowed_mime_types = VALUES(allowed_mime_types);