import fs from 'node:fs'
import crypto from 'node:crypto'
import mysql from 'mysql2/promise'

const TEST_DATABASE = `wcrm_compatibility_integration_${process.pid}_${crypto.randomBytes(4).toString('hex')}`
const FORBIDDEN_DATABASES = new Set(['wcrm', 'wcrm_test', 'production', 'mysql', 'information_schema'])

function readConfig() {
  const config = {}
  if (fs.existsSync('.env.local')) {
    for (const line of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
      const match = line.match(/^([^#=]+)=(.*)$/)
      if (match) config[match[1].trim()] = match[2].trim().replace(/^['"]|['"]$/g, '')
    }
  }
  return {
    host: process.env.MYSQL_HOST || config.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || config.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || config.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD ?? config.MYSQL_PASSWORD ?? '',
  }
}

function assertDisposable(database) {
  if (!database.startsWith('wcrm_') || !database.includes('integration') || FORBIDDEN_DATABASES.has(database)) {
    throw new Error('Refusing to use database outside the disposable integration guard')
  }
}

async function main() {
  assertDisposable(TEST_DATABASE)
  const base = readConfig()
  if (!['localhost', '127.0.0.1', '::1'].includes(base.host.toLowerCase())) {
    throw new Error('Compatibility integration tests are restricted to a loopback MySQL host')
  }
  const admin = await mysql.createConnection(base)
  await admin.query(`CREATE DATABASE \`${TEST_DATABASE}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
  await admin.end()

  const pool = mysql.createPool({ ...base, database: TEST_DATABASE, waitForConnections: true, connectionLimit: 10 })
  try {
    await pool.query(`CREATE TABLE accounts (
      id CHAR(36) PRIMARY KEY, name VARCHAR(255) NOT NULL
    ) ENGINE=InnoDB`)
    await pool.query(`CREATE TABLE contacts (
      id CHAR(36) PRIMARY KEY, account_id CHAR(36) NOT NULL,
      name VARCHAR(255) NULL, UNIQUE KEY uq_contact_account (id, account_id)
    ) ENGINE=InnoDB`)
    await pool.query(`CREATE TABLE tags (
      id CHAR(36) PRIMARY KEY, account_id CHAR(36) NOT NULL,
      name VARCHAR(255) NOT NULL,
      UNIQUE KEY uq_tag_account_name (account_id, name)
    ) ENGINE=InnoDB`)

    const accountA = '11111111-1111-1111-1111-111111111111'
    const accountB = '22222222-2222-2222-2222-222222222222'
    await pool.execute('INSERT INTO accounts (id,name) VALUES (?,?),(?,?)', [accountA, 'Account A', accountB, 'Account B'])

    async function batchInsert(table, rows, accountId) {
      if (!['accounts', 'contacts', 'tags'].includes(table)) throw new Error('Unsupported compatibility table')
      const normalized = rows.map((row) => ({ ...row }))
      for (const row of normalized) {
        if (table === 'accounts') {
          if (row.id && row.id !== accountId) throw new Error('Cross-account write blocked')
          row.id = accountId
        } else {
          if (row.account_id && row.account_id !== accountId) throw new Error('Cross-account write blocked')
          row.account_id = accountId
        }
      }
      const keys = Object.keys(normalized[0])
      const sql = `INSERT INTO \`${table}\` (${keys.map((key) => `\`${key}\``).join(',')}) VALUES ${normalized.map(() => `(${keys.map(() => '?').join(',')})`).join(',')}`
      const params = normalized.flatMap((row) => keys.map((key) => row[key]))
      await pool.execute(sql, params)
    }

    await batchInsert('contacts', [
      { id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', name: 'One' },
      { id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', name: 'Two' },
    ], accountA)
    let [contactRows] = await pool.execute('SELECT id,name FROM contacts WHERE account_id=? ORDER BY id', [accountA])
    if (contactRows.length !== 2) throw new Error('Multiple compatibility insert rows were not preserved')
    console.log('- compatibility batch insert: passed')

    async function duplicateSafeUpsert(table, rows, accountId) {
      const normalized = rows.map((row) => {
        const copy = { ...row }
        if (table === 'accounts') {
          if (copy.id && copy.id !== accountId) throw new Error('Cross-account write blocked')
          copy.id = accountId
        } else {
          if (copy.account_id && copy.account_id !== accountId) throw new Error('Cross-account write blocked')
          copy.account_id = accountId
        }
        return copy
      })
      const keys = Object.keys(normalized[0])
      const updateKeys = keys.filter((key) => key !== 'id' && key !== 'account_id')
      const sql = `INSERT INTO \`${table}\` (${keys.map((key) => `\`${key}\``).join(',')}) VALUES ${normalized.map(() => `(${keys.map(() => '?').join(',')})`).join(',')} ON DUPLICATE KEY UPDATE ${updateKeys.map((key) => `\`${key}\`=VALUES(\`${key}\`)`).join(', ')}`
      await pool.execute(sql, normalized.flatMap((row) => keys.map((key) => row[key])))
    }

    await batchInsert('tags', [{ id: 'cccccccc-cccc-cccc-cccc-cccccccccccc', name: 'VIP' }], accountA)
    await duplicateSafeUpsert('tags', [{ id: 'cccccccc-cccc-cccc-cccc-cccccccccccc', name: 'Priority' }], accountA)
    let [tagRows] = await pool.execute('SELECT name FROM tags WHERE account_id=? AND id=?', [accountA, 'cccccccc-cccc-cccc-cccc-cccccccccccc'])
    if (tagRows[0]?.name !== 'Priority') throw new Error('Upsert did not update the intended record')
    console.log('- compatibility upsert update: passed')

    await duplicateSafeUpsert('tags', [{ id: 'dddddddd-dddd-dddd-dddd-dddddddddddd', name: 'New' }], accountA)
    await duplicateSafeUpsert('tags', [{ id: 'dddddddd-dddd-dddd-dddd-dddddddddddd', name: 'Newer' }], accountA)
    let [duplicateRows] = await pool.execute('SELECT COUNT(*) AS count FROM tags WHERE account_id=? AND name IN (?,?)', [accountA, 'New', 'Newer'])
    if (Number(duplicateRows[0].count) !== 1) throw new Error('Duplicate key behavior was not preserved')
    console.log('- compatibility duplicate-key handling: passed')

    let crossAccountRejected = false
    try {
      await batchInsert('contacts', [{ id: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', account_id: accountB, name: 'Spoofed' }], accountA)
    } catch (error) {
      crossAccountRejected = error.message === 'Cross-account write blocked'
    }
    if (!crossAccountRejected) throw new Error('Cross-account compatibility write was accepted')
    console.log('- cross-account write denial: passed')

    await pool.query('DELETE FROM accounts WHERE id=?', [accountA])
  } finally {
    await pool.end()
  }
}

main().then(async () => {
  const admin = await mysql.createConnection(readConfig())
  await admin.query(`DROP DATABASE IF EXISTS \`${TEST_DATABASE}\``)
  await admin.end()
  console.log(`Compatibility batch integration verified in disposable database ${TEST_DATABASE}; database removed`)
}).catch(async (error) => {
  console.error(`Compatibility batch integration failed: ${error.message}`)
  try {
    const admin = await mysql.createConnection(readConfig())
    await admin.query(`DROP DATABASE IF EXISTS \`${TEST_DATABASE}\``)
    await admin.end()
  } catch {}
  process.exitCode = 1
})
