import fs from 'node:fs';
import mysql from 'mysql2/promise';
import crypto from 'node:crypto';

const database = `wcrm_integration_${process.pid}_${crypto.randomBytes(4).toString('hex')}`;
const FORBIDDEN_DATABASES = new Set(['wcrm', 'wcrm_test', 'production', 'mysql', 'information_schema']);

function readLocalConfig() {
  const config = {};
  for (const line of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([^#=]+)=(.*)$/);
    if (!match) continue;
    config[match[1].trim()] = match[2].trim().replace(/^['"]|['"]$/g, '');
  }
  return config;
}

async function main() {
  const c = readLocalConfig();
  const base = {
    host: process.env.MYSQL_HOST || c.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || c.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || c.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD ?? c.MYSQL_PASSWORD ?? '',
  };
  if (!['localhost', '127.0.0.1', '::1'].includes(base.host.toLowerCase())) {
    throw new Error('MySQL concurrency integration is restricted to a loopback MySQL host');
  }
  if (!database.startsWith('wcrm_') || !database.includes('integration') || FORBIDDEN_DATABASES.has(database)) {
    throw new Error('Refusing to use database outside the disposable integration guard');
  }
  const admin = await mysql.createConnection(base);
  await admin.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  const pool = mysql.createPool({ ...base, database, waitForConnections: true, connectionLimit: 4 });
  try {
  await pool.execute(`CREATE TABLE integration_broadcast_claims (
    id CHAR(36) NOT NULL PRIMARY KEY,
    account_id CHAR(36) NOT NULL,
    delivery_locked_at DATETIME(3) NULL,
    delivery_lock_token CHAR(36) NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

  const accountId = crypto.randomUUID();
  const broadcastId = crypto.randomUUID();
  await pool.execute('DELETE FROM integration_broadcast_claims WHERE id = ?', [broadcastId]);
  await pool.execute('INSERT INTO integration_broadcast_claims (id, account_id) VALUES (?, ?)', [broadcastId, accountId]);

  const now = new Date();
  const staleCutoff = new Date(now.getTime() - 30 * 60 * 1000);
  const claim = () => {
    const token = crypto.randomUUID();
    return pool.execute(
      `UPDATE integration_broadcast_claims
       SET delivery_locked_at = ?, delivery_lock_token = ?
       WHERE id = ? AND account_id = ?
         AND (delivery_locked_at IS NULL OR delivery_locked_at < ?)`,
      [now, token, broadcastId, accountId, staleCutoff],
    );
  };

  const results = await Promise.all([claim(), claim()]);
  const winners = results.filter(([result]) => result.affectedRows === 1).length;
  const [rows] = await pool.execute('SELECT delivery_lock_token FROM integration_broadcast_claims WHERE id = ? AND account_id = ?', [broadcastId, accountId]);

  if (winners !== 1 || rows.length !== 1 || !rows[0].delivery_lock_token) {
    throw new Error(`Concurrent claim verification failed: winners=${winners}`);
  }
  console.log(`Concurrent claim verified in disposable database ${database}: exactly 1 of 2 workers claimed the recipient/broadcast.`);
  } finally {
    await pool.end();
    await admin.query(`DROP DATABASE \`${database}\``);
    await admin.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
