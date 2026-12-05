-- PostgreSQL RPC replacement: use a parameterized JOIN from contacts to contact_tags, scoped by account_id, with LIMIT/OFFSET and COUNT(*) OVER(). No schema change.
SELECT '025 tag filtering is application query logic' AS migration_note;
