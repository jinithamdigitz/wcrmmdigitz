-- Migration 017 Part 4: Create accounts and link profiles
-- Safe for the current empty database; also supports existing users.

INSERT INTO accounts (id, name, owner_user_id)
SELECT
    u.id,
    COALESCE(
        NULLIF(p.full_name, ''),
        NULLIF(JSON_UNQUOTE(JSON_EXTRACT(u.raw_user_meta_data, '$.full_name')), ''),
        u.email
    ),
    u.id
FROM users u
LEFT JOIN profiles p ON p.user_id = u.id
WHERE NOT EXISTS (
    SELECT 1
    FROM accounts a
    WHERE a.owner_user_id = u.id
);

UPDATE profiles p
JOIN accounts a ON a.owner_user_id = p.user_id
SET
    p.account_id = a.id,
    p.account_role = 'owner'
WHERE p.account_id IS NULL;