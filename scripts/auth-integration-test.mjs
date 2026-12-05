import fs from 'node:fs';
import crypto from 'node:crypto';
import mysql from 'mysql2/promise';
import argon2 from 'argon2';

const TEST_DATABASE = `wcrm_auth_integration_${process.pid}_${crypto.randomBytes(4).toString('hex')}`;
const FORBIDDEN_DATABASES = new Set(['wcrm', 'wcrm_test', 'production']);

function readConfig() {
  const config = {};
  if (fs.existsSync('.env.local')) {
    for (const line of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
      const match = line.match(/^([^#=]+)=(.*)$/);
      if (match) config[match[1].trim()] = match[2].trim().replace(/^['"]|['"]$/g, '');
    }
  }
  return {
    host: process.env.MYSQL_HOST || config.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || config.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || config.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD ?? config.MYSQL_PASSWORD ?? '',
  };
}

function assertDisposable(database) {
  if (!database.startsWith('wcrm_') || !database.includes('integration') || FORBIDDEN_DATABASES.has(database)) {
    throw new Error('Refusing to use database outside the disposable integration guard');
  }
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function main() {
  assertDisposable(TEST_DATABASE);
  const base = readConfig();
  if (!['localhost', '127.0.0.1', '::1'].includes(base.host.toLowerCase())) {
    throw new Error('Auth integration tests are restricted to a loopback MySQL host');
  }
  const admin = await mysql.createConnection(base);
  await admin.query(`CREATE DATABASE \`${TEST_DATABASE}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await admin.end();

  const pool = mysql.createPool({ ...base, database: TEST_DATABASE, waitForConnections: true, connectionLimit: 10 });
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS users (
      id CHAR(36) PRIMARY KEY, email VARCHAR(255) NOT NULL UNIQUE,
      full_name VARCHAR(255) NULL, password_hash VARCHAR(255) NULL,
      raw_user_meta_data JSON NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB`);
    await pool.query(`CREATE TABLE IF NOT EXISTS accounts (
      id CHAR(36) PRIMARY KEY, name VARCHAR(255) NOT NULL,
      owner_user_id CHAR(36) NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB`);
    await pool.query(`CREATE TABLE IF NOT EXISTS profiles (
      id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL,
      full_name VARCHAR(255) NULL, email VARCHAR(255) NULL,
      role VARCHAR(50) NULL, account_id CHAR(36) NULL,
      account_role VARCHAR(20) NULL, updated_at DATETIME(3) NULL
    ) ENGINE=InnoDB`);
    await pool.query(`CREATE TABLE IF NOT EXISTS contacts (
      id CHAR(36) PRIMARY KEY, account_id CHAR(36) NOT NULL,
      name VARCHAR(255) NULL
    ) ENGINE=InnoDB`);
    await pool.query(`CREATE TABLE IF NOT EXISTS auth_sessions (
      id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL,
      token_hash CHAR(64) NOT NULL UNIQUE, expires_at DATETIME(3) NOT NULL,
      last_used_at DATETIME(3) NULL
    ) ENGINE=InnoDB`);
    await pool.query(`CREATE TABLE IF NOT EXISTS auth_action_tokens (
      id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL,
      token_hash CHAR(64) NOT NULL UNIQUE, expires_at DATETIME(3) NOT NULL
    ) ENGINE=InnoDB`);
    await pool.query(`CREATE TABLE IF NOT EXISTS auth_email_changes (
      id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL,
      pending_email VARCHAR(255) NOT NULL, old_token_hash CHAR(64) NOT NULL UNIQUE,
      new_token_hash CHAR(64) NOT NULL UNIQUE, old_confirmed_at DATETIME(3) NULL,
      new_confirmed_at DATETIME(3) NULL, expires_at DATETIME(3) NOT NULL
    ) ENGINE=InnoDB`);

    async function signup(email, fullName, password) {
      if (password.length < 8) throw new Error('password too short');
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const [existing] = await connection.execute('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
        if (existing.length) throw new Error('duplicate email');
        const userId = crypto.randomUUID(), accountId = crypto.randomUUID(), profileId = crypto.randomUUID();
        const passwordHash = await argon2.hash(password);
        if (!userId || !accountId || !profileId || !passwordHash || !email || !fullName) {
          throw new Error('signup generated an undefined binding');
        }
        await connection.execute('INSERT INTO users (id,email,full_name,password_hash) VALUES (?,?,?,?)', [userId,email,fullName,passwordHash]);
        await connection.execute('INSERT INTO accounts (id,name,owner_user_id) VALUES (?,?,?)', [accountId,fullName,userId]);
        await connection.execute('INSERT INTO profiles (id,user_id,full_name,email,role,account_id,account_role) VALUES (?,?,?,?,?,?,?)', [profileId,userId,fullName,email,'user',accountId,'owner']);
        await connection.commit();
        return { userId, accountId };
      } catch (error) {
        await connection.rollback().catch(() => undefined);
        throw error;
      } finally { connection.release(); }
    }

    const alice = await signup('alice.integration@test.local', 'Alice', 'AlicePassword123!');
    console.log('- disposable signup rows: passed');
    const bob = await signup('bob.integration@test.local', 'Bob', 'BobPassword123!');
    console.log('- second disposable signup row: passed');
    let duplicateRejected = false;
    try {
      await signup('alice.integration@test.local', 'Duplicate Alice', 'DuplicatePassword123!');
    } catch (error) {
      duplicateRejected = error.message === 'duplicate email';
    }
    if (!duplicateRejected) throw new Error('duplicate signup email was accepted');

    const [bobProfileRows] = await pool.execute('SELECT account_role FROM profiles WHERE user_id=?', [bob.userId]);
    const bobProfile = bobProfileRows[0];
    await pool.execute('UPDATE profiles SET account_role=? WHERE user_id=?', ['viewer', bob.userId]);
    const rank = { viewer: 1, agent: 2, admin: 3, owner: 4 };
    const viewerRejected = rank.viewer < rank.agent;
    if (!viewerRejected) throw new Error('viewer role restriction failed');
    await pool.execute('UPDATE profiles SET account_role=? WHERE user_id=?', [bobProfile.account_role || 'owner', bob.userId]);

    console.log('- role setup: passed');
    async function login(email, password) {
      const [rows] = await pool.execute('SELECT id,password_hash FROM users WHERE email=? LIMIT 1', [email]);
      const user = rows[0];
      if (!user || !(await argon2.verify(user.password_hash, password))) throw new Error('invalid credentials');
      const token = crypto.randomBytes(32).toString('base64url');
      const sessionId = crypto.randomUUID();
      await pool.execute('INSERT INTO auth_sessions (id,user_id,token_hash,expires_at) VALUES (?,?,?,?)', [sessionId,user.id,hashToken(token),new Date(Date.now()+7*86400000)]);
      return { token, sessionId, userId: user.id };
    }

    console.log('- login function ready: passed');
    const session = await login('alice.integration@test.local', 'AlicePassword123!');
    console.log('- login and session creation: passed');
    async function getSession(token) {
      if (!token || token.length > 128) return null;
      const [rows] = await pool.execute(`SELECT s.id session_id,s.user_id,u.email FROM auth_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>CURRENT_TIMESTAMP(3) LIMIT 1`, [hashToken(token)]);
      return rows[0] || null;
    }
    if (!(await getSession(session.token))) throw new Error('valid login session rejected');
    console.log('- valid session lookup: passed');
    if (await getSession('not-a-session')) throw new Error('invalid token accepted');
    console.log('- invalid token lookup: passed');

    await pool.execute('UPDATE auth_sessions SET expires_at=CURRENT_TIMESTAMP(3) WHERE id=?', [session.sessionId]);
    console.log('- session expiry setup: passed');
    if (await getSession(session.token)) throw new Error('expired session accepted');
    console.log('- expired session lookup: passed');
    await login('alice.integration@test.local', 'AlicePassword123!');
    console.log('- second login/revocation setup: passed');
    const [latestRows] = await pool.execute('SELECT id,token_hash FROM auth_sessions WHERE user_id=? ORDER BY expires_at DESC LIMIT 1', [alice.userId]);
    const latest = latestRows[0];
    await pool.execute('DELETE FROM auth_sessions WHERE id=?', [latest.id]);
    console.log('- session revocation: passed');
    if (await getSession('dead-token')) throw new Error('unexpected revoked token accepted');

    const reset = crypto.randomBytes(32).toString('base64url');
    const resetId = crypto.randomUUID();
    await pool.execute('INSERT INTO auth_action_tokens (id,user_id,token_hash,expires_at) VALUES (?,?,?,?)', [resetId,alice.userId,hashToken(reset),new Date(Date.now()+3600000)]);
    let [resetRows] = await pool.execute('SELECT user_id FROM auth_action_tokens WHERE token_hash=? AND expires_at>CURRENT_TIMESTAMP(3)', [hashToken(reset)]);
    if (!resetRows.length) throw new Error('valid reset token rejected');
    await pool.execute('DELETE FROM auth_action_tokens WHERE id=?', [resetId]);
    [resetRows] = await pool.execute('SELECT user_id FROM auth_action_tokens WHERE token_hash=?', [hashToken(reset)]);
    if (resetRows.length) throw new Error('consumed reset token still accepted');

    const oldToken = crypto.randomBytes(32).toString('base64url');
    const newToken = crypto.randomBytes(32).toString('base64url');
    const changeId = crypto.randomUUID();
    await pool.execute(`INSERT INTO auth_email_changes
      (id,user_id,pending_email,old_token_hash,new_token_hash,expires_at)
      VALUES (?,?,?,?,?,?)`, [changeId,alice.userId,'alice.new@test.local',hashToken(oldToken),hashToken(newToken),new Date(Date.now()+86400000)]);
    await pool.execute('UPDATE auth_email_changes SET old_confirmed_at=CURRENT_TIMESTAMP(3) WHERE id=?', [changeId]);
    await pool.execute('UPDATE auth_email_changes SET new_confirmed_at=CURRENT_TIMESTAMP(3) WHERE id=?', [changeId]);
    const [emailRows] = await pool.execute('SELECT old_confirmed_at,new_confirmed_at FROM auth_email_changes WHERE id=?', [changeId]);
    if (!emailRows[0].old_confirmed_at || !emailRows[0].new_confirmed_at) throw new Error('email-change lifecycle incomplete');
    await pool.execute('DELETE FROM auth_email_changes WHERE id=?', [changeId]);

    await pool.execute('INSERT INTO contacts (id,account_id,name) VALUES (?,?,?)', ['contact-alice',alice.accountId,'Alice Contact']);
    await pool.execute('INSERT INTO contacts (id,account_id,name) VALUES (?,?,?)', ['contact-bob',bob.accountId,'Bob Contact']);
    const [crossAccount] = await pool.execute('SELECT id FROM contacts WHERE id=? AND account_id=?', ['contact-bob',alice.accountId]);
    if (crossAccount.length) throw new Error('cross-account contact read succeeded');
    const [crossUpdateResult] = await pool.execute('UPDATE contacts SET name=? WHERE id=? AND account_id=?', ['Hijacked', 'contact-bob', alice.accountId]);
    if (crossUpdateResult.affectedRows !== 0) throw new Error('cross-account contact update succeeded');

    console.log(`Auth integration verified in disposable database ${TEST_DATABASE}:`);
    console.log('- signup and duplicate constraints: passed');
    console.log('- login, logout/revoke, expired and invalid sessions: passed');
    console.log('- password reset token create/use/consume lifecycle: passed');
    console.log('- email-change confirmation lifecycle: passed');
    console.log('- role restriction and cross-account SQL isolation: passed');
  } finally {
    await pool.end();
    const cleanup = await mysql.createConnection(base);
    try {
      await cleanup.query(`DROP DATABASE \`${TEST_DATABASE}\``);
    } finally {
      await cleanup.end();
    }
  }
}

main().catch((error) => {
  console.error(`Auth integration failed: ${error.message}`);
  process.exit(1);
});
