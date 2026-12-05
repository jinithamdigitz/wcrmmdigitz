/* eslint-disable @typescript-eslint/no-require-imports */

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const {
  BASELINE_FROM,
  BASELINE_THROUGH,
  migrationSetChecksum,
  isBaselineMigration,
  validateBaselineRecord,
  classifyMigrations,
  verifyBaselinePostconditions,
} = require('./migration-baseline-core')

const migrationsDir = path.join(process.cwd(), 'mysql-migrations')
const errors = []
const info = []
const requiredEnvironment = [
  'MYSQL_HOST',
  'MYSQL_PORT',
  'MYSQL_DATABASE',
  'MYSQL_USER',
]
const migration017Order = [
  '017_account_sharing.sql',
  '017_account_sharing_profiles.sql',
  '017_account_sharing_domain_columns.sql',
  '017_account_sharing_backfill.sql',
]
const requiredCoreTables = [
  'users',
  'profiles',
  'contacts',
  'conversations',
  'messages',
  'accounts',
  'flows',
  'flow_runs',
  'broadcasts',
  'broadcast_recipients',
  'whatsapp_config',
]
const historicalMigrationChecksums = {
  '009_message_actions.sql': '2f59d7f1cb34a168d27693b2da0660b6362690560eda545aabcdec34398a8d9c',
  '010_flows.sql': '96261f26f16f9aa58efc335ee01eb1d49a024b7cdd763babc21e27345e2552c4',
}
const duplicateChecks = [
  {
    label: 'contacts.account_id/wa_user_id',
    table: 'contacts',
    columns: ['account_id', 'wa_user_id'],
    where: '`wa_user_id` IS NOT NULL',
  },
  {
    label: 'contacts.account_id/phone_normalized',
    table: 'contacts',
    columns: ['account_id', 'phone_normalized'],
    where: '`phone_normalized` IS NOT NULL',
  },
  {
    label: 'conversations.account_id/contact_id',
    table: 'conversations',
    columns: ['account_id', 'contact_id'],
  },
  {
    label: 'messages.conversation_id/message_id',
    table: 'messages',
    columns: ['conversation_id', 'message_id'],
    where: '`conversation_id` IS NOT NULL AND `message_id` IS NOT NULL',
  },
  {
    label: 'whatsapp_config.phone_number_id',
    table: 'whatsapp_config',
    columns: ['phone_number_id'],
    where: '`phone_number_id` IS NOT NULL',
  },
  {
    label: 'broadcast_recipients.whatsapp_message_id',
    table: 'broadcast_recipients',
    columns: ['whatsapp_message_id'],
    where: '`whatsapp_message_id` IS NOT NULL',
  },
  {
    label: 'message_templates.user_id/name/language',
    table: 'message_templates',
    columns: ['user_id', 'name', 'language'],
  },
  {
    label: 'flow_runs.active user_id/contact_id',
    table: 'flow_runs',
    columns: ['user_id', 'contact_id', 'status'],
    where: '`status` = \'active\' AND `contact_id` IS NOT NULL',
  },
]

function sortMigrations(a, b) {
  const numberA = Number(a.slice(0, 3))
  const numberB = Number(b.slice(0, 3))
  if (numberA !== numberB) return numberA - numberB
  if (numberA === 17) {
    return migration017Order.indexOf(a) - migration017Order.indexOf(b)
  }
  return a.localeCompare(b)
}

function loadMigrations() {
  if (!fs.existsSync(migrationsDir)) {
    errors.push('mysql-migrations directory is missing')
    return []
  }

  const names = fs.readdirSync(migrationsDir)
    .filter((name) => name.endsWith('.sql'))
    .sort(sortMigrations)

  if (names.length === 0) {
    errors.push('No SQL migration files were found')
    return names
  }

  for (const name of names) {
    if (!/^\d{3}_[a-z0-9][a-z0-9_-]*\.sql$/i.test(name)) {
      errors.push(`Invalid migration filename: ${name}`)
    }
  }

  const byNumber = new Map()
  for (const name of names) {
    const number = name.slice(0, 3)
    byNumber.set(number, [...(byNumber.get(number) || []), name])
  }

  const largest = Math.max(...[...byNumber.keys()].map(Number))
  const missing = []
  for (let number = 1; number <= largest; number += 1) {
    const padded = String(number).padStart(3, '0')
    if (!byNumber.has(padded)) missing.push(padded)
  }
  if (missing.length) {
    errors.push(`Missing numbered migration files: ${missing.join(', ')}`)
  }

  for (const [number, group] of byNumber) {
    if (group.length > 1) {
      if (number !== '017' || group.join('|') !== migration017Order.join('|')) {
        errors.push(`Unexpected duplicate migration number ${number}: ${group.join(', ')}`)
      } else {
        info.push(`Migration 017 dependency order enforced: ${group.join(' -> ')}`)
      }
    }
  }

  const repairMigration = path.join(migrationsDir, '046_broadcast_delivery_claim_repair.sql')
  if (fs.existsSync(repairMigration)) {
    const sql = fs.readFileSync(repairMigration, 'utf8')
    if (!/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+`?migration_ledger`?/i.test(sql)) {
      errors.push('Migration 046 no longer creates migration_ledger; review ledger provisioning')
    }
  }

  return names
}

function checkEnvironment() {
  const missing = requiredEnvironment.filter((name) => !process.env[name]?.trim())
  if (
    process.env.MYSQL_PASSWORD === undefined &&
    process.env.MYSQL_ALLOW_EMPTY_PASSWORD !== '1'
  ) {
    missing.push('MYSQL_PASSWORD')
  } else if (
    !process.env.MYSQL_PASSWORD?.trim() &&
    process.env.MYSQL_ALLOW_EMPTY_PASSWORD !== '1'
  ) {
    errors.push('MYSQL_PASSWORD is empty; set MYSQL_ALLOW_EMPTY_PASSWORD=1 only for an intentionally passwordless local database')
  }
  if (missing.length) {
    errors.push(`Missing required environment variable(s): ${missing.join(', ')}`)
  }

  if (process.env.MYSQL_PORT?.trim() && !/^\d{1,5}$/.test(process.env.MYSQL_PORT)) {
    errors.push('MYSQL_PORT must be an integer from 1 to 65535')
  } else if (process.env.MYSQL_PORT?.trim()) {
    const port = Number(process.env.MYSQL_PORT)
    if (port < 1 || port > 65535) errors.push('MYSQL_PORT must be an integer from 1 to 65535')
  }

  const isDisposableDatabase =
    process.env.MYSQL_ALLOW_DISPOSABLE_DATABASE === '1' &&
    /^wcrm_preflight_test_[a-z0-9_]+$/i.test(process.env.MYSQL_DATABASE || '')
  if (
    process.env.MYSQL_DATABASE?.trim() &&
    process.env.MYSQL_DATABASE !== 'wcrm' &&
    !isDisposableDatabase
  ) {
    errors.push('MYSQL_DATABASE must be wcrm; migration 001 explicitly selects that database')
  }
  if (isDisposableDatabase && !['localhost', '127.0.0.1', '::1'].includes((process.env.MYSQL_HOST || '').toLowerCase())) {
    errors.push('Disposable preflight databases are allowed only on a loopback MySQL host')
  }
}

function report(toStderr = false) {
  const writeInfo = toStderr ? console.error : console.log
  for (const message of info) writeInfo(`INFO: ${message}`)
  for (const message of errors) console.error(`ERROR: ${message}`)
}

function schemaChecksum(fileName) {
  const contents = fs.readFileSync(path.join(migrationsDir, fileName), 'utf8')
  return crypto.createHash('sha256')
    .update(contents.replace(/\r\n?/g, '\n'), 'utf8')
    .digest('hex')
}

function displayMigrationPath(fileName) {
  return `mysql-migrations/${fileName}`
}

function acceptedChecksums(fileName) {
  const filePath = path.join(migrationsDir, fileName)
  const contents = fs.readFileSync(filePath)
  const normalized = contents.toString('utf8').replace(/\r\n?/g, '\n')
  const windowsLineEndings = normalized.replace(/\n/g, '\r\n')
  const historicalChecksum = historicalMigrationChecksums[fileName]
  return new Set([
    schemaChecksum(fileName),
    crypto.createHash('sha256').update(contents).digest('hex'),
    crypto.createHash('sha256').update(windowsLineEndings, 'utf8').digest('hex'),
    ...(historicalChecksum ? [historicalChecksum] : []),
  ])
}

async function checkDatabase(migrations) {
  checkEnvironment()
  if (errors.length) return null

  const mysql = require('mysql2/promise')
  const connection = await mysql.createConnection({
    host: process.env.MYSQL_HOST,
    port: Number(process.env.MYSQL_PORT),
    database: process.env.MYSQL_DATABASE,
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD,
    connectTimeout: 5000,
  })

  let transactionStarted = false
  try {
    await connection.query('START TRANSACTION READ ONLY')
    transactionStarted = true

    const [tableRows] = await connection.execute(
      'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = ?',
      ['BASE TABLE']
    )
    const tables = new Set(tableRows.map((row) => row.TABLE_NAME))
    const existingApplicationTables = [...tables].filter(
      (table) => !['migration_ledger', 'schema_baselines'].includes(table)
    )
    const hasApplicationSchema = existingApplicationTables.length > 0
    const expectedMigrationSetChecksum = migrationSetChecksum(migrationsDir, migrations)
    let baselineValid = false
    let baselineRows = []

    if (tables.has('schema_baselines')) {
      const [baselineColumnRows] = await connection.execute(
        'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
        ['schema_baselines']
      )
      const baselineColumns = new Set(baselineColumnRows.map((row) => row.COLUMN_NAME))
      const requiredBaselineColumns = [
        'baseline_name',
        'covered_from',
        'covered_through',
        'migration_set_checksum',
        'postconditions_checksum',
        'postconditions',
        'execution_history',
        'verified_at_utc',
        'verification_notes',
      ]
      const missingBaselineColumns = requiredBaselineColumns.filter((column) => !baselineColumns.has(column))
      if (missingBaselineColumns.length) {
        errors.push(`schema_baselines is missing required column(s): ${missingBaselineColumns.join(', ')}`)
      } else {
        const [rows] = await connection.execute(
          `SELECT baseline_name, covered_from, covered_through, migration_set_checksum,
                  postconditions_checksum, postconditions, execution_history,
                  verified_at_utc, verification_notes
           FROM schema_baselines`
        )
        baselineRows = rows
      }
    }

    if (hasApplicationSchema) {
      const baseline = validateBaselineRecord(baselineRows, expectedMigrationSetChecksum)
      baselineValid = baseline.valid
      if (!baseline.valid) {
        errors.push(
          `${baseline.error}; migrations ${BASELINE_FROM}–${BASELINE_THROUGH} remain history-unknown and are not eligible for replay`
        )
      } else {
        info.push(
          `Baseline-covered, history unknown: migrations ${BASELINE_FROM}–${BASELINE_THROUGH}; verified ${new Date(baseline.row.verified_at_utc).toISOString()}`
        )
        const postconditions = await verifyBaselinePostconditions(connection)
        if (postconditions.failures.length) {
          errors.push(`Schema baseline postcondition failure(s): ${postconditions.failures.join(', ')}`)
        }
      }
    } else {
      info.push('Database has no application schema; it appears ready for a fresh install')
    }

    let ledgerRows = []
    if (tables.has('migration_ledger')) {
      const [ledgerColumnRows] = await connection.execute(
        'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
        ['migration_ledger']
      )
      const ledgerColumns = new Set(ledgerColumnRows.map((row) => row.COLUMN_NAME))
      const expectedLedgerColumns = [
        'migration_name',
        'checksum',
        'applied_at',
        'verified_at',
        'verification_notes',
      ]
      const missingLedgerColumns = expectedLedgerColumns.filter((column) => !ledgerColumns.has(column))
      if (missingLedgerColumns.length) {
        errors.push(`migration_ledger is missing required column(s): ${missingLedgerColumns.join(', ')}`)
        const classification = classifyMigrations({
          migrations,
          recordedNames: new Set(),
          baselineValid,
          hasApplicationSchema,
        })
        return { ...classification, tables, columns: new Set() }
      }
      ;[ledgerRows] = await connection.execute(
        'SELECT migration_name, checksum, verified_at FROM migration_ledger'
      )
    } else if (hasApplicationSchema) {
      errors.push('Existing application tables have no migration_ledger; establish the migration ledger before upgrading')
    }

    const migrationsByName = new Map(migrations.map((name, index) => [name, index]))
    const recorded = new Map()
    let highestAppliedIndex = -1

    for (const row of ledgerRows) {
      const name = String(row.migration_name)
      const expectedIndex = migrationsByName.get(name)
      if (expectedIndex === undefined) {
        errors.push(`Ledger contains migration absent from this release: ${name}`)
        continue
      }
      if (recorded.has(name)) {
        errors.push(`Ledger contains duplicate entry: ${name}`)
        continue
      }
      recorded.set(name, row)
      if (isBaselineMigration(name) && hasApplicationSchema) {
        errors.push(`Ledger entry conflicts with the history-unknown schema baseline: ${name}`)
      } else {
        highestAppliedIndex = Math.max(highestAppliedIndex, expectedIndex)
      }

      if (!acceptedChecksums(name).has(row.checksum)) {
        errors.push(`Checksum mismatch for ${name}; refusing to treat modified SQL as applied`)
      }
      if (row.verified_at === null) {
        errors.push(`Ledger entry is not verified: ${name}`)
      }
    }

    for (let index = 0; index <= highestAppliedIndex; index += 1) {
      if (hasApplicationSchema && isBaselineMigration(migrations[index])) continue
      if (!recorded.has(migrations[index])) {
        errors.push(`Migration ledger gap before a later applied migration: ${migrations[index]}`)
      }
    }

    const classification = classifyMigrations({
      migrations,
      recordedNames: new Set(recorded.keys()),
      baselineValid,
      hasApplicationSchema,
    })
    const { pending } = classification
    if (pending.length) info.push(`Pending migration(s): ${pending.join(', ')}`)
    if (!ledgerRows.length && hasApplicationSchema && tables.has('migration_ledger')) {
      errors.push('migration_ledger is empty but application tables exist; verify and record recent migrations before upgrading')
    }

    const [columnRows] = await connection.execute(
      'SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()'
    )
    const columns = new Set(columnRows.map((row) => `${row.TABLE_NAME}.${row.COLUMN_NAME}`))
    const lastMigration = migrations[migrations.length - 1]
    if (recorded.has(lastMigration)) {
      for (const tableName of requiredCoreTables) {
        if (!tables.has(tableName)) errors.push(`Schema inconsistency: required table is missing: ${tableName}`)
      }
      const requiredLatestColumns = [
        'broadcasts.delivery_locked_at',
        'broadcasts.delivery_lock_token',
        'broadcast_recipients.delivery_attempt_id',
        'broadcast_recipients.delivery_started_at',
        'messages.reply_to_message_id',
        'flow_runs.active_contact_guard',
      ]
      for (const column of requiredLatestColumns) {
        if (!columns.has(column)) errors.push(`Schema inconsistency: required column is missing: ${column}`)
      }
      const [deliveryLockIndexes] = await connection.execute(
        'SELECT COUNT(*) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?',
        ['broadcasts', 'idx_broadcasts_account_delivery_lock']
      )
      if (Number(deliveryLockIndexes[0].n) < 1) {
        errors.push('Schema inconsistency: required index is missing: broadcasts.idx_broadcasts_account_delivery_lock')
      }

      const [statusChecks] = await connection.execute(
        `SELECT COUNT(*) AS n
         FROM information_schema.TABLE_CONSTRAINTS AS tc
         JOIN information_schema.CHECK_CONSTRAINTS AS cc
           ON cc.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA
          AND cc.CONSTRAINT_NAME = tc.CONSTRAINT_NAME
         WHERE tc.CONSTRAINT_SCHEMA = DATABASE()
           AND tc.TABLE_NAME = ?
           AND tc.CONSTRAINT_NAME = ?
           AND tc.CONSTRAINT_TYPE = 'CHECK'
           AND cc.CHECK_CLAUSE LIKE '%sending%'`,
        ['broadcast_recipients', 'chk_broadcast_recipient_status']
      )
      if (Number(statusChecks[0].n) !== 1) {
        errors.push('Schema inconsistency: broadcast_recipients.chk_broadcast_recipient_status does not allow sending')
      }

      const [messageReplyIndexes] = await connection.execute(
        `SELECT COUNT(*) AS n
         FROM information_schema.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = ?
           AND COLUMN_NAME = ?
           AND SEQ_IN_INDEX = 1
           AND INDEX_NAME IN ('idx_messages_reply_to', 'fk_messages_reply_to')`,
        ['messages', 'reply_to_message_id']
      )
      if (Number(messageReplyIndexes[0].n) < 1) {
        errors.push('Schema inconsistency: messages.reply_to_message_id has no supporting index (including fk_messages_reply_to)')
      }

      const [messageReplyColumns] = await connection.execute(
        `SELECT COLUMN_TYPE, IS_NULLABLE
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = ?
           AND COLUMN_NAME = ?`,
        ['messages', 'reply_to_message_id']
      )
      if (
        messageReplyColumns.length !== 1 ||
        String(messageReplyColumns[0]?.COLUMN_TYPE).toLowerCase() !== 'char(36)' ||
        String(messageReplyColumns[0]?.IS_NULLABLE).toUpperCase() !== 'YES'
      ) {
        errors.push('Schema inconsistency: messages.reply_to_message_id must be nullable CHAR(36)')
      }

      const [messageReplyForeignKeys] = await connection.execute(
        `SELECT COUNT(*) AS n
         FROM information_schema.KEY_COLUMN_USAGE AS k
         JOIN information_schema.REFERENTIAL_CONSTRAINTS AS r
           ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA
          AND r.TABLE_NAME = k.TABLE_NAME
          AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
         WHERE k.CONSTRAINT_SCHEMA = DATABASE()
           AND k.TABLE_NAME = ?
           AND k.COLUMN_NAME = ?
           AND k.REFERENCED_TABLE_NAME = ?
           AND k.REFERENCED_COLUMN_NAME = ?
           AND (
             SELECT COUNT(*)
             FROM information_schema.KEY_COLUMN_USAGE AS k2
             WHERE k2.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA
               AND k2.TABLE_NAME = k.TABLE_NAME
               AND k2.CONSTRAINT_NAME = k.CONSTRAINT_NAME
           ) = 1
           AND r.DELETE_RULE = 'SET NULL'`,
        ['messages', 'reply_to_message_id', 'messages', 'id']
      )
      if (Number(messageReplyForeignKeys[0].n) !== 1) {
        errors.push('Schema inconsistency: messages.reply_to_message_id must reference messages.id with ON DELETE SET NULL')
      }

      const [flowGuardColumns] = await connection.execute(
        `SELECT COLUMN_TYPE, EXTRA, GENERATION_EXPRESSION
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = ?
           AND COLUMN_NAME = ?`,
        ['flow_runs', 'active_contact_guard']
      )
      const flowGuard = flowGuardColumns[0]
      if (
        !flowGuard ||
        String(flowGuard.COLUMN_TYPE).toLowerCase() !== 'char(36)' ||
        !String(flowGuard.EXTRA).toUpperCase().includes('STORED GENERATED') ||
        !String(flowGuard.GENERATION_EXPRESSION).toLowerCase().includes('status') ||
        !String(flowGuard.GENERATION_EXPRESSION).toLowerCase().includes('active') ||
        !String(flowGuard.GENERATION_EXPRESSION).toLowerCase().includes('contact_id') ||
        !String(flowGuard.GENERATION_EXPRESSION).toLowerCase().includes('else')
      ) {
        errors.push('Schema inconsistency: flow_runs.active_contact_guard is not the expected stored generated column')
      }

      const [flowGuardIndexes] = await connection.execute(
        `SELECT NON_UNIQUE, COUNT(*) AS column_count,
                GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS columns_list
         FROM information_schema.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = ?
           AND INDEX_NAME = ?
         GROUP BY NON_UNIQUE`,
        ['flow_runs', 'uq_flow_runs_active_contact']
      )
      const flowGuardIndex = flowGuardIndexes[0]
      if (
        !flowGuardIndex ||
        Number(flowGuardIndex.NON_UNIQUE) !== 0 ||
        Number(flowGuardIndex.column_count) !== 2 ||
        flowGuardIndex.columns_list !== 'user_id,active_contact_guard'
      ) {
        errors.push('Schema inconsistency: flow_runs.uq_flow_runs_active_contact is missing or has an unexpected definition')
      }

      const [flowContactForeignKeys] = await connection.execute(
        `SELECT DELETE_RULE
         FROM information_schema.REFERENTIAL_CONSTRAINTS
         WHERE CONSTRAINT_SCHEMA = DATABASE()
           AND TABLE_NAME = ?
           AND CONSTRAINT_NAME = ?`,
        ['flow_runs', 'fk_flow_runs_contact']
      )
      if (
        flowContactForeignKeys.length !== 1 ||
        !['RESTRICT', 'NO ACTION'].includes(String(flowContactForeignKeys[0]?.DELETE_RULE).toUpperCase())
      ) {
        errors.push('Schema inconsistency: flow_runs.fk_flow_runs_contact must use RESTRICT; contact deletion unlinks runs transactionally')
      }
    }

    for (const check of duplicateChecks) {
      if (!tables.has(check.table) || !check.columns.every((column) => columns.has(`${check.table}.${column}`))) {
        continue
      }
      const groupBy = check.columns.map((column) => `\`${column}\``).join(', ')
      const [duplicateRows] = await connection.query(
        `SELECT COUNT(*) AS duplicate_groups FROM (SELECT ${groupBy} FROM \`${check.table}\` WHERE ${check.where || '1 = 1'} GROUP BY ${groupBy} HAVING COUNT(*) > 1) AS duplicates`
      )
      if (Number(duplicateRows[0].duplicate_groups) > 0) {
        errors.push(`Schema/data precheck failed: duplicate ${check.label} groups found (${duplicateRows[0].duplicate_groups})`)
      }
    }

    return { pending, tables, columns }
  } finally {
    if (transactionStarted) await connection.rollback()
    await connection.end()
  }
}

async function main() {
  const mode = process.argv[2] || '--static'
  if (!['--static', '--list', '--check-db', '--pending'].includes(mode)) {
    console.error('Usage: node scripts/migration-preflight.js [--static|--list|--check-db|--pending]')
    process.exitCode = 2
    return
  }

  const migrations = loadMigrations()
  if (mode === '--list') {
    report(true)
    if (!errors.length) {
      for (const name of migrations) console.log(displayMigrationPath(name))
    } else {
      process.exitCode = 1
    }
    return
  }

  if (mode === '--static') {
    info.push(`Static checks passed for ${migrations.length} migration file(s); no database was contacted`)
    report()
    if (errors.length) process.exitCode = 1
    return
  }

  const result = await checkDatabase(migrations)
  report(mode === '--pending')
  if (errors.length) {
    process.exitCode = 1
    return
  }

  if (mode === '--pending') {
    for (const name of result.pending) console.log(displayMigrationPath(name))
  } else {
    console.log(`Read-only preflight complete: ${result.pending.length} pending migration(s); no database writes performed`)
  }
}

main().catch((error) => {
  console.error(`ERROR: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
