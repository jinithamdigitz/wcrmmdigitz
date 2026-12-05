/* eslint-disable @typescript-eslint/no-require-imports */

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const mysql = require('mysql2/promise')
const {
  BASELINE_NAME,
  BASELINE_FROM,
  BASELINE_THROUGH,
  HISTORY_STATUS,
  postconditionIds,
  postconditionsChecksum,
  migrationSetChecksum,
  verifyBaselinePostconditions,
} = require('./migration-baseline-core')

const migrationsDir = path.resolve(process.cwd(), 'mysql-migrations')
const requiredRecentMigrations = [
  '045_broadcast_delivery_claims.sql',
  '046_broadcast_delivery_claim_repair.sql',
  '047_flow_runs_active_contact_guard_repair.sql',
  '048_message_reply_schema_repair.sql',
]

function fail(message) {
  console.error(message)
  process.exitCode = 1
}

function checksumsFor(filePath) {
  const contents = fs.readFileSync(filePath)
  const normalized = contents.toString('utf8').replace(/\r\n?/g, '\n')
  const windowsLineEndings = normalized.replace(/\n/g, '\r\n')
  return new Set([
    crypto.createHash('sha256').update(normalized, 'utf8').digest('hex'),
    crypto.createHash('sha256').update(contents).digest('hex'),
    crypto.createHash('sha256').update(windowsLineEndings, 'utf8').digest('hex'),
  ])
}

function validateEnvironment() {
  if (process.env.MYSQL_BASELINE_ALLOW_WRITE !== '1') {
    throw new Error('Set MYSQL_BASELINE_ALLOW_WRITE=1 to explicitly allow baseline metadata writes')
  }
  if (!['localhost', '127.0.0.1', '::1'].includes((process.env.MYSQL_HOST || '').toLowerCase())) {
    throw new Error('Baseline registration is permitted only on a loopback MySQL host')
  }
  const isDisposableDatabase =
    process.env.MYSQL_BASELINE_ALLOW_DISPOSABLE === '1' &&
    /^wcrm_preflight_test_[a-z0-9_]+$/i.test(process.env.MYSQL_DATABASE || '')
  if (process.env.MYSQL_DATABASE !== 'wcrm' && !isDisposableDatabase) {
    throw new Error('MYSQL_DATABASE must be wcrm; baseline registration cannot target another database')
  }
  if (isDisposableDatabase && !['localhost', '127.0.0.1', '::1'].includes((process.env.MYSQL_HOST || '').toLowerCase())) {
    throw new Error('Disposable baseline registration is permitted only on a loopback MySQL host')
  }

  const required = ['MYSQL_HOST', 'MYSQL_PORT', 'MYSQL_USER']
  const missing = required.filter((name) => !process.env[name]?.trim())
  if (
    process.env.MYSQL_PASSWORD === undefined &&
    process.env.MYSQL_ALLOW_EMPTY_PASSWORD !== '1'
  ) {
    missing.push('MYSQL_PASSWORD')
  } else if (!process.env.MYSQL_PASSWORD?.trim() && process.env.MYSQL_ALLOW_EMPTY_PASSWORD !== '1') {
    throw new Error('MYSQL_PASSWORD is empty; set MYSQL_ALLOW_EMPTY_PASSWORD=1 only for an intentionally passwordless local database')
  }
  if (missing.length) {
    throw new Error(`Missing required environment variable(s): ${missing.join(', ')}`)
  }
  if (!/^\d{1,5}$/.test(process.env.MYSQL_PORT) || Number(process.env.MYSQL_PORT) < 1 || Number(process.env.MYSQL_PORT) > 65535) {
    throw new Error('MYSQL_PORT must be an integer from 1 to 65535')
  }
}

async function main() {
  if (process.argv[2] !== 'establish') {
    throw new Error('Usage: npm run migration:baseline -- establish')
  }
  validateEnvironment()

  const migrations = fs.readdirSync(migrationsDir)
    .filter((name) => name.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b))
  const expectedMigrationSetChecksum = migrationSetChecksum(migrationsDir, migrations)
  let connection
  let transactionStarted = false

  try {
    connection = await mysql.createConnection({
      host: process.env.MYSQL_HOST,
      port: Number(process.env.MYSQL_PORT),
      database: process.env.MYSQL_DATABASE,
      user: process.env.MYSQL_USER,
      password: process.env.MYSQL_PASSWORD,
      connectTimeout: 5000,
    })
    await connection.query('START TRANSACTION READ ONLY')
    transactionStarted = true

    const [tableRows] = await connection.execute(
      `SELECT TABLE_NAME FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'`
    )
    const tables = new Set(tableRows.map((row) => row.TABLE_NAME))
    if (!tables.has('migration_ledger')) {
      throw new Error('migration_ledger is missing; establish verified records for migrations 045–048 first')
    }

    const [ledgerColumns] = await connection.execute(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'migration_ledger'`
    )
    const columnNames = new Set(ledgerColumns.map((row) => row.COLUMN_NAME))
    for (const column of ['migration_name', 'checksum', 'verified_at']) {
      if (!columnNames.has(column)) throw new Error(`migration_ledger is missing required column: ${column}`)
    }

    const [ledgerRows] = await connection.execute(
      `SELECT migration_name, checksum, verified_at
       FROM migration_ledger
       WHERE migration_name IN (?, ?, ?, ?)`,
      requiredRecentMigrations
    )
    const ledgerByName = new Map(ledgerRows.map((row) => [row.migration_name, row]))
    for (const name of requiredRecentMigrations) {
      const row = ledgerByName.get(name)
      const migrationPath = path.join(migrationsDir, name)
      if (!row || row.verified_at === null || !checksumsFor(migrationPath).has(row.checksum)) {
        throw new Error(`Migration ${name} is not present with a verified current checksum; refusing to establish the legacy baseline`)
      }
    }

    const result = await verifyBaselinePostconditions(connection)
    if (result.failures.length) {
      throw new Error(`Current schema/data postconditions failed: ${result.failures.join(', ')}`)
    }
    await connection.commit()
    transactionStarted = false
    await connection.end()
    connection = null

    const schema = await mysql.createConnection({
      host: process.env.MYSQL_HOST,
      port: Number(process.env.MYSQL_PORT),
      database: process.env.MYSQL_DATABASE,
      user: process.env.MYSQL_USER,
      password: process.env.MYSQL_PASSWORD,
      connectTimeout: 5000,
    })
    try {
      await schema.query(
        `CREATE TABLE IF NOT EXISTS schema_baselines (
          baseline_name VARCHAR(100) NOT NULL PRIMARY KEY,
          covered_from CHAR(3) NOT NULL,
          covered_through CHAR(3) NOT NULL,
          migration_set_checksum CHAR(64) NOT NULL,
          postconditions_checksum CHAR(64) NOT NULL,
          postconditions JSON NOT NULL,
          execution_history VARCHAR(20) NOT NULL,
          verified_at_utc DATETIME(3) NOT NULL,
          verification_notes VARCHAR(1000) NOT NULL,
          CONSTRAINT chk_schema_baselines_history_unknown
            CHECK (execution_history = 'unknown')
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
      )

      const [existing] = await schema.execute(
        'SELECT baseline_name FROM schema_baselines'
      )
      if (existing.length) {
        throw new Error('schema_baselines already contains a record; refusing to overwrite or append baseline history')
      }

      const [baselineColumns] = await schema.execute(
        `SELECT COLUMN_NAME FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'schema_baselines'`
      )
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
      const actualBaselineColumns = new Set(baselineColumns.map((row) => row.COLUMN_NAME))
      const missingBaselineColumns = requiredBaselineColumns.filter((column) => !actualBaselineColumns.has(column))
      if (missingBaselineColumns.length) {
        throw new Error(`Existing schema_baselines table has an incompatible definition: missing ${missingBaselineColumns.join(', ')}`)
      }

      await schema.beginTransaction()
      const verifiedAtUtc = new Date().toISOString().slice(0, 23).replace('T', ' ')
      await schema.execute(
        `INSERT INTO schema_baselines (
          baseline_name, covered_from, covered_through, migration_set_checksum,
          postconditions_checksum, postconditions, execution_history,
          verified_at_utc, verification_notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          BASELINE_NAME,
          BASELINE_FROM,
          BASELINE_THROUGH,
          expectedMigrationSetChecksum,
          postconditionsChecksum(),
          JSON.stringify(postconditionIds),
          HISTORY_STATUS,
          verifiedAtUtc,
          'Current schema/data postconditions verified; historical execution of migrations 001-044 unknown.',
        ]
      )
      await schema.commit()
      console.log(
        `Recorded separate schema baseline ${BASELINE_NAME}: migrations ${BASELINE_FROM}-${BASELINE_THROUGH} postconditions verified; historical execution unknown.`
      )
    } finally {
      await schema.end()
    }
  } finally {
    if (connection) {
      if (transactionStarted) await connection.rollback()
      await connection.end()
    }
  }
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)))
