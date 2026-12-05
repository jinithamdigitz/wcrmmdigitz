-- PostgreSQL grants/RLS do not port directly; enforce slot limits with an atomic MySQL update in application code.
SELECT '031 app-layer replacement required; no schema change' AS migration_note;
