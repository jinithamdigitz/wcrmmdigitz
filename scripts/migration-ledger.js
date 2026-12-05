/* eslint-disable @typescript-eslint/no-require-imports */

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const mysql = require('mysql2/promise')

function usage() {
  console.error('Usage: node scripts/migration-ledger.js verify <migration.sql> (--column=table.column | --index=table.index | --table=table) [--notes=text]')
  process.exit(2)
}

const [, , command, migrationArg, ...args] = process.argv
if (command !== 'verify' || !migrationArg) usage()

const migrationsDir = path.resolve(process.cwd(), 'mysql-migrations')
const migrationPath = path.resolve(
  migrationArg.includes('/') || migrationArg.includes('\\')
    ? migrationArg
    : path.join(migrationsDir, migrationArg)
)
if (path.dirname(migrationPath) !== migrationsDir) {
  console.error('Migration must be a file directly inside mysql-migrations')
  process.exit(2)
}
if (!/^\d{3}_[a-z0-9][a-z0-9_-]*\.sql$/i.test(path.basename(migrationPath))) {
  console.error('Migration filename is invalid')
  process.exit(2)
}
if (!fs.existsSync(migrationPath)) {
  console.error('Migration file does not exist')
  process.exit(2)
}

const columnChecks = []
const tableChecks = []
const indexChecks = []
let notes = ''
for (const arg of args) {
  if (arg.startsWith('--column=')) columnChecks.push(arg.slice('--column='.length))
  else if (arg.startsWith('--table=')) tableChecks.push(arg.slice('--table='.length))
  else if (arg.startsWith('--index=')) indexChecks.push(arg.slice('--index='.length))
  else if (arg.startsWith('--notes=')) notes = arg.slice('--notes='.length)
  else usage()
}
if (columnChecks.length + tableChecks.length + indexChecks.length === 0) usage()

const requiredEnvironment = [
  'MYSQL_HOST',
  'MYSQL_PORT',
  'MYSQL_DATABASE',
  'MYSQL_USER',
]

function migrationChecksums(filePath) {
  const contents = fs.readFileSync(filePath)
  const normalized = contents.toString('utf8').replace(/\r\n?/g, '\n')
  const windowsLineEndings = normalized.replace(/\n/g, '\r\n')
  return {
    canonical: crypto.createHash('sha256').update(normalized, 'utf8').digest('hex'),
    accepted: new Set([
      crypto.createHash('sha256').update(normalized, 'utf8').digest('hex'),
      crypto.createHash('sha256').update(contents).digest('hex'),
      crypto.createHash('sha256').update(windowsLineEndings, 'utf8').digest('hex'),
    ]),
  }
}
const missingEnvironment = requiredEnvironment.filter((name) => !process.env[name]?.trim())
if (
  process.env.MYSQL_PASSWORD === undefined &&
  process.env.MYSQL_ALLOW_EMPTY_PASSWORD !== '1'
) {
  missingEnvironment.push('MYSQL_PASSWORD')
} else if (
  !process.env.MYSQL_PASSWORD?.trim() &&
  process.env.MYSQL_ALLOW_EMPTY_PASSWORD !== '1'
) {
  console.error('MYSQL_PASSWORD is empty; set MYSQL_ALLOW_EMPTY_PASSWORD=1 only for an intentionally passwordless local database')
  process.exit(2)
}
if (missingEnvironment.length) {
  console.error(`Missing required environment variable(s): ${missingEnvironment.join(', ')}`)
  process.exit(2)
}
if (!/^\d{1,5}$/.test(process.env.MYSQL_PORT) || Number(process.env.MYSQL_PORT) < 1 || Number(process.env.MYSQL_PORT) > 65535) {
  console.error('MYSQL_PORT must be an integer from 1 to 65535')
  process.exit(2)
}
if (process.env.MYSQL_DATABASE !== 'wcrm') {
  console.error('MYSQL_DATABASE must be wcrm; migration 001 explicitly selects that database')
  process.exit(2)
}

async function main() {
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
    await connection.beginTransaction()
    transactionStarted = true

    for (const tableName of tableChecks) {
      const [rows] = await connection.execute(
        'SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?',
        [tableName]
      )
      if (Number(rows[0].n) !== 1) throw new Error(`Missing verified table: ${tableName}`)
    }
    for (const item of columnChecks) {
      const dot = item.indexOf('.')
      if (dot < 1) throw new Error(`Invalid column check: ${item}`)
      const tableName = item.slice(0, dot)
      const columnName = item.slice(dot + 1)
      const [rows] = await connection.execute(
        'SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',
        [tableName, columnName]
      )
      if (Number(rows[0].n) !== 1) throw new Error(`Missing verified column: ${item}`)
    }
    for (const item of indexChecks) {
      const dot = item.indexOf('.')
      if (dot < 1) throw new Error(`Invalid index check: ${item}`)
      const tableName = item.slice(0, dot)
      const indexName = item.slice(dot + 1)
      const [rows] = await connection.execute(
        'SELECT COUNT(*) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND INDEX_NAME=?',
        [tableName, indexName]
      )
      if (Number(rows[0].n) < 1) throw new Error(`Missing verified index: ${item}`)
    }

    const migrationName = path.basename(migrationPath)
    const { canonical: checksum, accepted } = migrationChecksums(migrationPath)
    const [ledgerTables] = await connection.execute(
      'SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
      ['migration_ledger']
    )
    if (Number(ledgerTables[0].n) !== 1) {
      throw new Error('migration_ledger table is missing; apply the ledger-provisioning migration before recording checksums')
    }

    const [existingRows] = await connection.execute(
      'SELECT checksum FROM migration_ledger WHERE migration_name = ? FOR UPDATE',
      [migrationName]
    )
    if (existingRows.length && !accepted.has(existingRows[0].checksum)) {
      throw new Error(`Recorded checksum differs from repository for ${migrationName}; refusing to overwrite the ledger`)
    }

    if (existingRows.length) {
      await connection.execute(
        'UPDATE migration_ledger SET checksum = ?, verified_at = CURRENT_TIMESTAMP(3), verification_notes = ? WHERE migration_name = ?',
        [checksum, notes || 'Explicit schema verification', migrationName]
      )
    } else {
      await connection.execute(
        `INSERT INTO migration_ledger
          (migration_name, checksum, applied_at, verified_at, verification_notes)
          VALUES (?, ?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3), ?)`,
        [migrationName, checksum, notes || 'Explicit schema verification']
      )
    }
    await connection.commit()
    transactionStarted = false
    console.log(`Recorded and verified migration ledger entry: ${migrationName}`)
  } finally {
    if (transactionStarted) await connection.rollback()
    await connection.end()
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
