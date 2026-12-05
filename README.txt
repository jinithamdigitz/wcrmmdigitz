WCRM MySQL database audit patch 043

This patch is based on comparing your uploaded original Supabase migrations 001–042 with the MySQL migration files in wcrm-mysql-current.zip.

Items found missing in the MySQL migration files:
- accounts.default_currency (original migration 021)
- contacts.phone_normalized and uniqueness by account + normalized phone (original migration 022)
- account-scoped automation/flow dispatch indexes (original migration 020)
- broadcasts.delivery_locked_at (original migration 038)

Before applying, keep your backup D:\wcrm-backup-before-024-041.sql. The script is guarded so it checks for existing columns/indexes. It does not delete or merge duplicate contacts. The phone uniqueness index is only added if no duplicate normalized phones exist.

Apply from PowerShell in D:\wamp64\www\wcrm-mysql:
& 'D:\wamp64\bin\mysql\mysql8.4.7\bin\mysql.exe' -u root wcrm -e "source D:/wamp64/www/wcrm-mysql/mysql-migrations/043_database_audit_missing_schema.sql"

Verify:
& 'D:\wamp64\bin\mysql\mysql8.4.7\bin\mysql.exe' -u root wcrm -e "SHOW COLUMNS FROM accounts LIKE 'default_currency'; SHOW COLUMNS FROM contacts LIKE 'phone_normalized'; SHOW COLUMNS FROM broadcasts LIKE 'delivery_locked_at'; SHOW INDEX FROM contacts; SHOW INDEX FROM automations; SHOW INDEX FROM flows;"

If idx_contacts_account_phone_normalized is skipped, check duplicates:
SELECT account_id, phone_normalized, COUNT(*) AS total FROM contacts WHERE phone_normalized IS NOT NULL GROUP BY account_id, phone_normalized HAVING COUNT(*) > 1;

Important: This patch fixes schema omissions only. PostgreSQL function behavior still requires application-layer replacements. In particular, contact merging from migration 022 and conversation merging from 036 are NOT automatically run because they can affect related data and must be handled carefully.
