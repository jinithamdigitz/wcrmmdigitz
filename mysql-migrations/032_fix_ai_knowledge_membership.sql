-- Enforce account_id scoping in MySQL-backed API queries; PostgreSQL RLS function is not portable.
SELECT '032 app-layer account scoping required; no schema change' AS migration_note;
