-- Migration 016: Flow Media

-- Allow the send_media node type
ALTER TABLE flow_nodes
    DROP CHECK chk_flow_nodes_type;

ALTER TABLE flow_nodes
    ADD CONSTRAINT chk_flow_nodes_type
    CHECK (node_type IN (
        'start',
        'send_buttons',
        'send_list',
        'send_message',
        'send_media',
        'collect_input',
        'condition',
        'set_tag',
        'handoff',
        'http_fetch',
        'end'
    ));

-- Configure the flow-media storage bucket
INSERT INTO storage_buckets (
    id,
    name,
    is_public,
    file_size_limit,
    allowed_mime_types
)
VALUES (
    'flow-media',
    'flow-media',
    1,
    16777216,
    JSON_ARRAY(
        'image/png',
        'image/jpeg',
        'image/webp',
        'video/mp4',
        'video/3gpp',
        'application/pdf',
        'application/vnd.ms-powerpoint',
        'application/msword',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/plain'
    )
)
ON DUPLICATE KEY UPDATE
    name = VALUES(name),
    is_public = VALUES(is_public),
    file_size_limit = VALUES(file_size_limit),
    allowed_mime_types = VALUES(allowed_mime_types);
