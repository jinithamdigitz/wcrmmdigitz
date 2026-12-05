import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import mysql from 'mysql2/promise'

const host = process.env.MYSQL_HOST
const port = Number(process.env.MYSQL_PORT)
const database = process.env.MYSQL_DATABASE
const user = process.env.MYSQL_USER
const password = process.env.MYSQL_PASSWORD ?? ''

if (process.env.MYSQL_TEST_ALLOW_DISPOSABLE_SCHEMA !== '1') {
  throw new Error('Set MYSQL_TEST_ALLOW_DISPOSABLE_SCHEMA=1 to create disposable test schemas')
}
if (!['localhost', '127.0.0.1', '::1'].includes(host?.toLowerCase())) {
  throw new Error('Migration integration test only permits a loopback MySQL host')
}
if (database !== 'wcrm') {
  throw new Error('MYSQL_DATABASE must identify the local wcrm connection')
}
if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !user) {
  throw new Error('MYSQL_HOST, MYSQL_PORT, and MYSQL_USER must be configured')
}
if (
  !password &&
  process.env.MYSQL_ALLOW_EMPTY_PASSWORD !== '1'
) {
  throw new Error('Set MYSQL_ALLOW_EMPTY_PASSWORD=1 only for an intentionally passwordless local database')
}

const migrationPath = path.join(
  process.cwd(),
  'mysql-migrations',
  '047_flow_runs_active_contact_guard_repair.sql'
)
const migrationSql = fs.readFileSync(migrationPath, 'utf8')
const createProcedureStart = migrationSql.indexOf('CREATE PROCEDURE')
const procedureEnd = migrationSql.indexOf('$$', createProcedureStart)
assert.notEqual(createProcedureStart, -1, 'Migration procedure must exist')
assert.notEqual(procedureEnd, -1, 'Migration procedure delimiter must exist')
const createProcedureSql = migrationSql.slice(createProcedureStart, procedureEnd).trim()
const disposableDatabases = []
const openConnections = new Set()
let admin

async function createSchema() {
  const schema = `wcrm_047_test_${crypto.randomBytes(6).toString('hex')}`
  await admin.query(
    `CREATE DATABASE \`${schema}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  )
  disposableDatabases.push(schema)

  const connection = await mysql.createConnection({
    host,
    port,
    user,
    password,
    database: schema,
  })
  openConnections.add(connection)

  for (const table of ['accounts', 'contacts', 'conversations', 'flows', 'messages', 'users']) {
    await connection.query(
      `CREATE TABLE \`${table}\` (
        id CHAR(36) COLLATE utf8mb4_unicode_ci NOT NULL PRIMARY KEY
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    )
  }

  await connection.query(`CREATE TABLE flow_runs (
    id CHAR(36) COLLATE utf8mb4_unicode_ci NOT NULL,
    flow_id CHAR(36) COLLATE utf8mb4_unicode_ci NOT NULL,
    user_id CHAR(36) COLLATE utf8mb4_unicode_ci NOT NULL,
    contact_id CHAR(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
    conversation_id CHAR(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
    status VARCHAR(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'active',
    current_node_key VARCHAR(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
    last_prompt_message_id CHAR(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
    vars JSON NOT NULL,
    reprompt_count INT NOT NULL DEFAULT 0,
    started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    last_advanced_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    ended_at DATETIME(3) DEFAULT NULL,
    end_reason TEXT COLLATE utf8mb4_unicode_ci,
    account_id CHAR(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
    KEY idx_flow_runs_flow_started(flow_id, started_at),
    KEY fk_flow_runs_user(user_id),
    KEY fk_flow_runs_contact(contact_id),
    KEY fk_flow_runs_conversation(conversation_id),
    KEY fk_flow_runs_prompt_message(last_prompt_message_id),
    KEY idx_flow_runs_account_id(account_id),
    CONSTRAINT fk_flow_runs_account FOREIGN KEY (account_id)
      REFERENCES accounts(id) ON DELETE CASCADE,
    CONSTRAINT fk_flow_runs_contact FOREIGN KEY (contact_id)
      REFERENCES contacts(id) ON DELETE SET NULL,
    CONSTRAINT fk_flow_runs_conversation FOREIGN KEY (conversation_id)
      REFERENCES conversations(id) ON DELETE SET NULL,
    CONSTRAINT fk_flow_runs_flow FOREIGN KEY (flow_id)
      REFERENCES flows(id) ON DELETE CASCADE,
    CONSTRAINT fk_flow_runs_prompt_message FOREIGN KEY (last_prompt_message_id)
      REFERENCES messages(id) ON DELETE SET NULL,
    CONSTRAINT fk_flow_runs_user FOREIGN KEY (user_id)
      REFERENCES users(id) ON DELETE CASCADE,
    CHECK (status IN ('active', 'completed', 'handed_off', 'timed_out', 'paused_by_agent', 'failed'))
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)

  return connection
}

async function applyMigration(connection) {
  await connection.query('DROP PROCEDURE IF EXISTS `_wcrm_repair_flow_runs_active_contact_guard`')
  await connection.query(createProcedureSql)
  await connection.query('CALL `_wcrm_repair_flow_runs_active_contact_guard`()')
  await connection.query('DROP PROCEDURE `_wcrm_repair_flow_runs_active_contact_guard`')
}

async function verifyGuard(connection) {
  const [columns] = await connection.query(
    `SELECT COLUMN_TYPE, EXTRA, GENERATION_EXPRESSION
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'flow_runs'
       AND COLUMN_NAME = 'active_contact_guard'`
  )
  assert.equal(String(columns[0]?.COLUMN_TYPE).toLowerCase(), 'char(36)')
  assert.ok(String(columns[0]?.EXTRA).includes('STORED GENERATED'))
  assert.match(String(columns[0]?.GENERATION_EXPRESSION).toLowerCase(), /status/)
  assert.match(String(columns[0]?.GENERATION_EXPRESSION).toLowerCase(), /contact_id/)

  const [indexes] = await connection.query(
    `SELECT NON_UNIQUE, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS columns_list
     FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'flow_runs'
       AND INDEX_NAME = 'uq_flow_runs_active_contact'
     GROUP BY NON_UNIQUE`
  )
  assert.equal(Number(indexes[0]?.NON_UNIQUE), 0)
  assert.equal(indexes[0]?.columns_list, 'user_id,active_contact_guard')

  const [foreignKeys] = await connection.query(
    `SELECT DELETE_RULE
     FROM information_schema.REFERENTIAL_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE()
       AND TABLE_NAME = 'flow_runs'
       AND CONSTRAINT_NAME = 'fk_flow_runs_contact'`
  )
  assert.equal(foreignKeys[0]?.DELETE_RULE, 'RESTRICT')
}

async function seedContactRun(connection, { userId, accountId, contactId, flowId, runId }) {
  await connection.query('INSERT INTO users (id) VALUES (?)', [userId])
  await connection.query('INSERT INTO accounts (id) VALUES (?)', [accountId])
  await connection.query('INSERT INTO contacts (id) VALUES (?)', [contactId])
  await connection.query('INSERT INTO flows (id) VALUES (?)', [flowId])
  await connection.query(
    `INSERT INTO flow_runs
       (id, flow_id, user_id, contact_id, status, vars, account_id)
     VALUES (?, ?, ?, ?, 'active', '{}', ?)`,
    [runId, flowId, userId, contactId, accountId]
  )
}

try {
  admin = await mysql.createConnection({ host, port, user, password })

  const workingSchema = await createSchema()
  await applyMigration(workingSchema)
  await verifyGuard(workingSchema)
  await applyMigration(workingSchema)
  await verifyGuard(workingSchema)

  const userId = crypto.randomUUID()
  const accountId = crypto.randomUUID()
  const contactId = crypto.randomUUID()
  const flowId = crypto.randomUUID()
  await seedContactRun(workingSchema, {
    userId,
    accountId,
    contactId,
    flowId,
    runId: crypto.randomUUID(),
  })

  await assert.rejects(
    workingSchema.query(
      `INSERT INTO flow_runs
         (id, flow_id, user_id, contact_id, status, vars, account_id)
       VALUES (?, ?, ?, ?, 'active', '{}', ?)`,
      [crypto.randomUUID(), flowId, userId, contactId, accountId]
    ),
    (error) => error.code === 'ER_DUP_ENTRY'
  )

  await workingSchema.beginTransaction()
  await workingSchema.execute(
    'UPDATE flow_runs SET contact_id = NULL WHERE account_id = ? AND contact_id = ?',
    [accountId, contactId]
  )
  await workingSchema.execute('DELETE FROM contacts WHERE id = ?', [contactId])
  await workingSchema.commit()

  const [retainedRuns] = await workingSchema.query(
    'SELECT COUNT(*) AS n FROM flow_runs WHERE user_id = ? AND contact_id IS NULL',
    [userId]
  )
  assert.equal(Number(retainedRuns[0].n), 1)
  await workingSchema.end()
  openConnections.delete(workingSchema)
  console.log('PASS migration apply, idempotency, unique guard, and contact unlink')

  const duplicateSchema = await createSchema()
  const duplicateUserId = crypto.randomUUID()
  const duplicateAccountId = crypto.randomUUID()
  const duplicateContactId = crypto.randomUUID()
  const duplicateFlowId = crypto.randomUUID()
  for (const [table, id] of [
    ['users', duplicateUserId],
    ['accounts', duplicateAccountId],
    ['contacts', duplicateContactId],
    ['flows', duplicateFlowId],
  ]) {
    await duplicateSchema.execute(`INSERT INTO \`${table}\` (id) VALUES (?)`, [id])
  }
  for (let index = 0; index < 2; index += 1) {
    await duplicateSchema.execute(
      `INSERT INTO flow_runs
         (id, flow_id, user_id, contact_id, status, vars, account_id)
       VALUES (?, ?, ?, ?, 'active', '{}', ?)`,
      [
        crypto.randomUUID(),
        duplicateFlowId,
        duplicateUserId,
        duplicateContactId,
        duplicateAccountId,
      ]
    )
  }

  await assert.rejects(
    applyMigration(duplicateSchema),
    (error) => error.sqlMessage?.includes('duplicate active user/contact runs')
  )
  const [partialColumns] = await duplicateSchema.query(
    `SELECT COUNT(*) AS n
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'flow_runs'
       AND COLUMN_NAME = 'active_contact_guard'`
  )
  const [partialIndexes] = await duplicateSchema.query(
    `SELECT COUNT(*) AS n
     FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'flow_runs'
       AND INDEX_NAME = 'uq_flow_runs_active_contact'`
  )
  assert.equal(Number(partialColumns[0].n), 0)
  assert.equal(Number(partialIndexes[0].n), 0)
  await duplicateSchema.end()
  openConnections.delete(duplicateSchema)
  console.log('PASS duplicate precheck stops before schema changes')
} finally {
  for (const connection of openConnections) {
    await connection.end().catch(() => undefined)
  }
  for (const schema of disposableDatabases) {
    const connection = admin
    if (connection) await connection.query(`DROP DATABASE IF EXISTS \`${schema}\``)
  }
  if (admin) await admin.end()
  console.log('PASS disposable schema cleanup')
}
