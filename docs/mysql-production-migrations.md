# MySQL migration and release checklist

This checklist is for preparing a release, not authorization to deploy. No
production database should be connected to, inspected, or changed while
following this repository review.

## What the repository currently guarantees

- `mysql-migrations/001_initial_schema.sql` creates/selects the database
  named `wcrm`. Configure the app and every migration command to use that
  exact database name.
- There are 51 SQL files covering migration numbers 001 through 048. The
  four `017` files have a dependency order that is different from ordinary
  alphabetical sorting. `migration-preflight.js --list` supplies the
  correct order, and the migration CI workflow uses it.
- The SQL files are not a transactional or universally repeatable migration
  runner. MySQL DDL may commit statement-by-statement; a failed migration can
  leave a partial schema. Do not blindly retry it. Stop, inspect the failure
  in a non-production copy, then restore or repair using a reviewed plan.
- Migration 046 creates `migration_ledger`, but it does not populate it.
  `scripts/migration-ledger.js` records the repository SHA-256 only after
  operator-supplied table/column/index checks pass. It refuses to overwrite a
  different checksum, normalizes line endings for cross-platform stability,
  and requires explicit database environment variables.
- A separate `schema_baselines` record can cover the current verified
  postconditions for migrations 001–044 while explicitly retaining
  `execution_history = 'unknown'`. It is not a migration-ledger entry and
  does not claim that those files historically ran.
- The CI workflow replays migrations on disposable MySQL. It does not back up
  deployment databases, certify production schema state, or test a restore.

## Pre-deployment validation commands

Run these from the release checkout. The first command is offline. The
database commands are read-only and must first be exercised against an
isolated staging or disposable database; this review did not run them against
any live database.

```bash
npm run migration:preflight
npm run migration:preflight:db
npm run --silent migration:pending
```

`migration:preflight:db`, `migration:pending`, and `migration:ledger` require
`MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_DATABASE`, `MYSQL_USER`, and
`MYSQL_PASSWORD` in the process environment. They do not load `.env.local`,
use localhost/root defaults, or print variable values. For a deliberately
passwordless local-only MySQL instance, set `MYSQL_ALLOW_EMPTY_PASSWORD=1`
explicitly in that process; never set it for production. The DB preflight
runs in a read-only transaction and reports checksum differences, ledger
gaps, missing latest-schema objects, and duplicate-data blockers for guarded
unique indexes. On a non-empty existing schema, migrations 001–044 are never
offered as pending SQL. The preflight requires a matching schema baseline;
without one, it reports that history is unknown and stops for review.

The one-time `npm run migration:baseline -- establish` command writes
`schema_baselines`, not `migration_ledger`. It is restricted to loopback
MySQL and the `wcrm` database, requires `MYSQL_BASELINE_ALLOW_WRITE=1`, and
refuses to proceed unless the current schema/data postconditions and verified
045–048 checksums pass. Run it only after an external backup has been
checksummed and restored into a disposable database, and after reviewing the
postcondition evidence. The record includes a UTC verification time, the
001–044 migration-set checksum, a postcondition-manifest checksum, and the
explicit statement that historical execution is unknown. A changed
001–044 file invalidates the baseline checksum and requires review; it does
not make those historical files safe to replay.

After a valid baseline is present, preflight reports 001–044 as
“baseline-covered, history unknown”; normal checksum and verified-ledger
checks continue for 045–048 and later migrations. `migration:pending` then
prints only unrecorded post-baseline migrations.

Use the output of `migration:pending` only after the preflight succeeds. It
prints paths in execution order; it does not apply or record migrations.

## Fresh database

1. Provision an empty MySQL 8.4-compatible database called `wcrm`, with an
   operator migration account scoped to the required DDL, trigger, and
   routine operations. Migration 001 contains `CREATE DATABASE IF NOT EXISTS`,
   so the migration account also needs the server privilege for that
   statement; remove temporary broad privileges after the migration window.
   Keep this separate from the application's runtime account. Confirm the
   application runtime also points to `wcrm`.
2. Set the five `MYSQL_*` variables through the deployment secret manager or
   protected operator environment. Do not put credentials in the repository,
   command history, build arguments, or terminal output.
3. Run the pre-deployment validation commands above. On an empty database,
   `migration:pending` should list every migration.
4. Take a database backup using the hosting provider's supported consistent
   backup method. For MySQL CLI-based deployments, a protected client option
   file (`MYSQL_CNF`) with `[client]` connection settings can be used without
   placing a password in the command. Keep it outside the repository with
   owner-only access, and use a separate file for the disposable restore
   instance:

   ```bash
   set -euo pipefail
   MYSQL_CNF=/secure/operator/path/wcrm-client.cnf
   BACKUP_DIR=/secure/backups
   mkdir -p "$BACKUP_DIR"
   backup="$BACKUP_DIR/wcrm-$(date -u +%Y%m%dT%H%M%SZ).sql"
   mysqldump --defaults-extra-file="$MYSQL_CNF" \
     --host="$MYSQL_HOST" --port="$MYSQL_PORT" --user="$MYSQL_USER" \
     --single-transaction --routines --triggers --events --hex-blob \
     wcrm > "$backup"
   test -s "$backup"
   sha256sum "$backup" > "$backup.sha256"
   sha256sum -c "$backup.sha256"
   ```

   `--single-transaction` provides a consistent snapshot for InnoDB tables;
   check table engines first. For non-transactional tables, use the hosting
   provider's locking/backup method and plan for its write interruption.
   Restore the dump into an empty `wcrm` database on a separate disposable
   MySQL instance (with `MYSQL_CNF` explicitly configured for that instance),
   then verify the restore:

   ```bash
   mysql --defaults-extra-file="$MYSQL_CNF" < "$backup"
   mysqlcheck --defaults-extra-file="$MYSQL_CNF" --check wcrm
   mysql --defaults-extra-file="$MYSQL_CNF" --database=wcrm \
     --batch --skip-column-names \
     -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'wcrm'"
   ```

   Never point the restore commands at the source database. Keep the backup,
   checksum, and restore-test evidence outside the repository.
5. Pause application writes, webhook delivery, and scheduled jobs for the
   migration window. Apply the printed files one at a time with the MySQL
   client. Use a protected MySQL option file outside the repository for
   credentials; do not use shell tracing or `--force`.

   ```bash
   set -euo pipefail
   MYSQL_CNF=/secure/operator/path/wcrm-client.cnf
   while IFS= read -r migration; do
     printf 'Applying %s\n' "$migration"
     mysql --defaults-extra-file="$MYSQL_CNF" --database=wcrm < "$migration"
   done < <(npm run --silent migration:pending)
   ```

6. Stop immediately on any failed command. Do not continue to later files or
   rerun the failed SQL automatically. Restore the verified pre-migration
   backup or perform a separately reviewed repair.
7. Verify each migration's intended postcondition against the resulting
   schema/data. Then record each migration with
   `npm run migration:ledger -- verify <migration.sql> --table=...`,
   `--column=table.column`, and/or `--index=table.index` arguments that
   actually represent that migration's postcondition. Use `--notes=...` to
   identify the reviewed check. The helper is an assertion recorder, not a
   general SQL migration runner; a weak or unrelated table check is not
   evidence that a migration succeeded.

   For example, after checking every column/index changed by migration 046:

   ```bash
   npm run migration:ledger -- verify 046_broadcast_delivery_claim_repair.sql \
     --column=broadcasts.delivery_locked_at \
     --column=broadcasts.delivery_lock_token \
     --index=broadcasts.idx_broadcasts_account_delivery_lock \
     --column=broadcast_recipients.delivery_attempt_id \
     --column=broadcast_recipients.delivery_started_at \
     --notes="Post-migration schema assertions reviewed"
   ```

   For migration 048, independently verify the reply-column definition, a
   leading index on that column, and its single-column self-reference with
   `ON DELETE SET NULL` before recording it:

   ```bash
   npm run migration:ledger -- verify 048_message_reply_schema_repair.sql \
     --column=messages.reply_to_message_id \
     --notes="Verified supporting index and SET NULL self-reference"
   ```

8. Rerun `npm run migration:preflight:db`. It must report no errors and no
   pending migration files before the release is considered schema-verified.

## Existing database upgrade

1. Do not replay all SQL against an existing schema. Confirm the exact
   deployed release and migration history from the operator's own records.
2. Take and test-restore a consistent backup before the maintenance window.
   Pause all application writers, webhooks, and scheduled jobs.
3. Run the read-only database preflight against an isolated copy first. A
   recorded migration with a changed repository checksum, a ledger gap, a
   missing object, or a duplicate-data blocker stops the upgrade.
4. If `migration_ledger` is absent or has no verified entries while
   application tables exist, stop. For a legacy installation whose current
   001–044 postconditions and 045–048 checksums have been independently
   verified, first backup and test-restore the target, then use the separate
   schema-baseline procedure above. Do not insert historical migration rows
   for 001–044 or describe them as executed. If those postconditions cannot be
   established, stop for a manual recovery plan; never replay the historical
   SQL as a shortcut.
5. Once the preflight is clean, capture the ordered pending-file output and
   apply only those files, one at a time, using the same fail-fast command
   shown for a fresh database. Verify and record each migration's actual
   postconditions before proceeding. Rerun the database preflight afterward.
6. Start the new application version only after schema verification. Check
   health, authentication, representative reads/writes, upload access, and
   background-job behavior before resuming normal traffic.

## Migration-specific review and manual prechecks

These are not exhaustive substitutes for reading the SQL and checking the
target schema. Run equivalent checks against a disposable copy first:

- Apply the four `017` files in this order:
  `017_account_sharing.sql`,
  `017_account_sharing_profiles.sql`,
  `017_account_sharing_domain_columns.sql`,
  `017_account_sharing_backfill.sql`. The backfill depends on the earlier
  account and profile/domain changes.
- `023_mysql_remaining_features.sql` says to run once against the intended
  MySQL conversion copy. It contains unguarded schema changes. It does not
  supply PostgreSQL RLS, Supabase Storage, pgvector, or all Supabase RPC
  behavior.
- Do not blindly replay `002`, `003`, `004`, `010`, `011`, `013`–`017`
  (except the data-only backfill), `019`, `021`–`023`: they contain
  unguarded schema/data changes, constraints, or unique indexes. `001`,
  `005`, `007`, and `012` replace named triggers/procedures; `003` and `005`
  install different broadcast-count trigger behavior and can double-count
  when both are present. `008` and `016` use duplicate-key updates that
  overwrite specified storage-bucket settings when rerun. `IF NOT EXISTS`
  table statements do not reconcile an existing table's definition.
- `006`, `018`, `020`, and `044` use guarded table creation but do not repair
  an incompatible existing table. `009` now ensures the nullable reply
  column and supporting index before adding its self-referencing foreign key.
  Its prior checksum remains accepted by the read-only migration preflight
  for existing ledger rows. Migration 048 repairs this schema on installations
  that already passed 009; it stops for incompatible definitions or orphaned
  reply references. `024`–`028`,
  `031`–`035`, and `041` are notes or application-layer behavior and do not
  apply schema changes; read each note rather than treating it as proof that
  another schema migration ran.
- Before unique constraints, inspect duplicates for WhatsApp phone IDs,
  template `(user_id, name, language)`, contact account-scoped WhatsApp IDs
  and normalized phones, conversation `(account_id, contact_id)`, and
  non-NULL message `(conversation_id, message_id)` values. Migrations 036,
  037, 040, and 043 can skip conditional indexes when data conflicts exist;
  such a skip must be resolved or explicitly accepted before release.
- Migration 014 alters template statuses and adds constraints; confirm
  existing status/button/quality-score values are compatible.
- Migrations 003 and 005 both install broadcast-recipient triggers with
  different behavior. Do not run them as an unordered or concurrent set.
- Migrations 045 and 046 can replace the broadcast-recipient status check.
  Confirm its intended allowed values, including `sending`, before applying.
  A stuck `sending` recipient may have been sent externally and is not
  automatically safe to retry.
- `010_flows.sql` must use `RESTRICT` on `flow_runs.contact_id`. MySQL 8.4
  rejects the stored generated guard when that same foreign key uses
  `ON DELETE SET NULL`. The historical file was corrected for fresh installs;
  its prior checksum remains accepted by the read-only migration preflight so
  an existing ledger row is not falsified. Do not replay migration 010.
- `047_flow_runs_active_contact_guard_repair.sql` repairs the missing active
  flow-run generated column and unique index, and converts the contact foreign
  key from `SET NULL` to `RESTRICT`. It checks for duplicate active
  `(user_id, contact_id)` runs and stops for manual review if any exist.
  Pause flow writers first. The contacts API unlinks matching flow runs and
  deletes contacts in one transaction, preserving the previous `SET NULL`
  behavior; direct SQL deletes are restricted while runs still reference a
  contact.
- `048_message_reply_schema_repair.sql` repairs the message reply column,
  supporting index, and self-referencing foreign key for databases that
  already passed migration 009. Pause message writers before applying it.
- Review every migration's `DROP`, `ALTER`, `UPDATE`, `DELETE`, unique-index,
  foreign-key, trigger, and procedure statements for the actual deployed
  schema. MySQL DDL does not provide an application-wide rollback transaction.

## Backup, rollback, and release gate

- Before an upgrade, capture a consistent database backup and a separate
  backup of the Compose `wcrm_uploads` volume. Verify checksums and test
  restores into disposable targets. Database and uploads may need to be
  restored together.
- A file checksum alone proves archive integrity, not that a restore works.
  Verify by restoring to a disposable database/volume and checking tables,
  representative row counts, archive contents, and sample file hashes.
- The supported rollback for an interrupted or failed DDL migration is to
  stop writers and restore the pre-migration database backup, upload-volume
  backup if needed, and matching application release. There is no general
  reverse migration set. Do not restore over a live target without an
  explicit maintenance approval and a second verified pre-restore backup.
- Do not announce production readiness until the production operator has
  separately configured `CRON_BASE_URL` and `AUTOMATION_CRON_SECRET`,
  verified an upload-volume restore, tested SMTP, and verified live Meta
  WhatsApp connectivity. These live services were not tested as part of this
  checklist.
