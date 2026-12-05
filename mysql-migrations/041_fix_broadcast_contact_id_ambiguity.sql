-- PostgreSQL broadcast RPC is not used by MySQL. App code must insert broadcast and recipients in one transaction.
SELECT '041 transaction behavior must be implemented in application code; no schema change' AS migration_note;
