import fs from 'node:fs';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import path from 'node:path';
import mysql from 'mysql2/promise';
import argon2 from 'argon2';

const TEST_DATABASE = `wcrm_http_integration_${process.pid}_${crypto.randomBytes(4).toString('hex')}`;
const FORBIDDEN_DATABASES = new Set(['wcrm', 'wcrm_test', 'production']);
const PORT = 3210;
const BASE_URL = `http://127.0.0.1:${PORT}`;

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

function cookieHeader(setCookie) {
  if (!setCookie) throw new Error('Response did not create the expected session cookie');
  return setCookie.split(';', 1)[0];
}

async function waitForServer(serverState) {
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE_URL}/login`, { redirect: 'manual' });
      if (response.status < 500) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Next.js test server did not become ready\n${serverState.output.slice(-4000)}`);
}

async function main() {
  assertDisposable(TEST_DATABASE);
  const base = readConfig();
  if (!['localhost', '127.0.0.1', '::1'].includes(base.host.toLowerCase())) {
    throw new Error('HTTP auth integration tests are restricted to a loopback MySQL host');
  }
  const admin = await mysql.createConnection(base);
  await admin.query(`CREATE DATABASE \`${TEST_DATABASE}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

  const pool = await mysql.createPool({ ...base, database: TEST_DATABASE, waitForConnections: true, connectionLimit: 10 });
  let server;
  let uploadedFilePath;

  try {
    await pool.query(`CREATE TABLE users (
      id CHAR(36) PRIMARY KEY, email VARCHAR(255) NOT NULL UNIQUE,
      full_name VARCHAR(255) NULL, password_hash VARCHAR(255) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB`);
    await pool.query(`CREATE TABLE accounts (
      id CHAR(36) PRIMARY KEY, name VARCHAR(255) NOT NULL,
      owner_user_id CHAR(36) NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB`);
    await pool.query(`CREATE TABLE profiles (
      id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL,
      full_name VARCHAR(255) NULL, email VARCHAR(255) NULL,
      role VARCHAR(50) NULL, account_id CHAR(36) NULL,
      account_role VARCHAR(20) NULL, avatar_url VARCHAR(512) NULL,
      beta_features JSON NULL, updated_at DATETIME(3) NULL
    ) ENGINE=InnoDB`);
    await pool.query(`CREATE TABLE auth_sessions (
      id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL,
      token_hash CHAR(64) NOT NULL UNIQUE, expires_at DATETIME(3) NOT NULL,
      last_used_at DATETIME(3) NULL
    ) ENGINE=InnoDB`);
    await pool.query(`CREATE TABLE contacts (
      id CHAR(36) PRIMARY KEY, account_id CHAR(36) NOT NULL,
      name VARCHAR(255) NULL, phone VARCHAR(64) NULL, email VARCHAR(255) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB`);
    await pool.query(`CREATE TABLE tags (
      id CHAR(36) PRIMARY KEY, account_id CHAR(36) NOT NULL,
      name VARCHAR(255) NULL, color VARCHAR(32) NULL
    ) ENGINE=InnoDB`);
    await pool.query(`CREATE TABLE contact_tags (
      contact_id CHAR(36) NOT NULL, tag_id CHAR(36) NOT NULL,
      PRIMARY KEY (contact_id, tag_id)
    ) ENGINE=InnoDB`);

    const aliceId = crypto.randomUUID();
    const bobId = crypto.randomUUID();
    const aliceAccount = crypto.randomUUID();
    const bobAccount = crypto.randomUUID();
    await pool.execute('INSERT INTO users (id,email,full_name,password_hash) VALUES (?,?,?,?)', [aliceId, 'alice.http@test.local', 'Alice HTTP', await argon2.hash('AlicePassword123!')]);
    await pool.execute('INSERT INTO users (id,email,full_name,password_hash) VALUES (?,?,?,?)', [bobId, 'bob.http@test.local', 'Bob HTTP', await argon2.hash('BobPassword123!')]);
    await pool.execute('INSERT INTO accounts (id,name,owner_user_id) VALUES (?,?,?)', [aliceAccount, 'Alice Account', aliceId]);
    await pool.execute('INSERT INTO accounts (id,name,owner_user_id) VALUES (?,?,?)', [bobAccount, 'Bob Account', bobId]);
    await pool.execute('INSERT INTO profiles (id,user_id,full_name,email,role,account_id,account_role) VALUES (?,?,?,?,?,?,?)', [crypto.randomUUID(), aliceId, 'Alice HTTP', 'alice.http@test.local', null, aliceAccount, 'owner']);
    await pool.execute('INSERT INTO profiles (id,user_id,full_name,email,role,account_id,account_role) VALUES (?,?,?,?,?,?,?)', [crypto.randomUUID(), bobId, 'Bob HTTP', 'bob.http@test.local', null, bobAccount, 'viewer']);
    await pool.execute('INSERT INTO contacts (id,account_id,name) VALUES (?,?,?)', ['alice-contact', aliceAccount, 'PRIVATE ALICE CONTACT']);
    await pool.execute('INSERT INTO contacts (id,account_id,name) VALUES (?,?,?)', ['bob-contact', bobAccount, 'PRIVATE BOB CONTACT']);

    server = spawn(process.execPath, [path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-p', String(PORT)], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        MYSQL_HOST: base.host,
        MYSQL_PORT: String(base.port),
        MYSQL_DATABASE: TEST_DATABASE,
        MYSQL_USER: base.user,
        MYSQL_PASSWORD: base.password,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const serverState = { output: '' };
    server.stdout.on('data', (data) => { serverState.output += data.toString(); });
    server.stderr.on('data', (data) => { serverState.output += data.toString(); });

    await waitForServer(serverState);

    let response = await fetch(`${BASE_URL}/dashboard`, { redirect: 'manual' });
    if (response.status !== 307) throw new Error(`Missing-session dashboard redirect returned ${response.status}`);
    if (!response.headers.get('location')?.includes('/login')) throw new Error('Missing-session dashboard did not redirect to login');
    console.log('- no-session dashboard redirect: passed');

    response = await fetch(`${BASE_URL}/api/auth/me`);
    if (response.status !== 401) throw new Error(`Missing-session API returned ${response.status}`);
    console.log('- no-session protected API: passed');

    response = await fetch(`${BASE_URL}/dashboard`, { headers: { cookie: `wcrm_session=${'x'.repeat(129)}` }, redirect: 'manual' });
    if (response.status !== 307) throw new Error(`Malformed cookie redirect returned ${response.status}`);
    console.log('- malformed cookie middleware: passed');

    response = await fetch(`${BASE_URL}/api/auth/me`, { headers: { cookie: 'wcrm_session=invalid-token-that-is-not-in-mysql' } });
    if (response.status !== 401) throw new Error(`Invalid session API returned ${response.status}`);
    console.log('- invalid session token: passed');

    await pool.execute('INSERT INTO auth_sessions (id,user_id,token_hash,expires_at) VALUES (?,?,?,?)', [crypto.randomUUID(), aliceId, hashToken('expired-token'), new Date(Date.now() - 60000)]);
    response = await fetch(`${BASE_URL}/api/auth/me`, { headers: { cookie: 'wcrm_session=expired-token' } });
    if (response.status !== 401) throw new Error(`Expired session API returned ${response.status}`);
    console.log('- expired session: passed');

    await pool.execute('INSERT INTO auth_sessions (id,user_id,token_hash,expires_at) VALUES (?,?,?,?)', [crypto.randomUUID(), aliceId, hashToken('revoked-token'), new Date(Date.now() + 3600000)]);
    await pool.execute('DELETE FROM auth_sessions WHERE token_hash=?', [hashToken('revoked-token')]);
    response = await fetch(`${BASE_URL}/api/auth/me`, { headers: { cookie: 'wcrm_session=revoked-token' } });
    if (response.status !== 401) throw new Error(`Revoked session API returned ${response.status}`);
    console.log('- revoked session: passed');

    response = await fetch(`${BASE_URL}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'alice.http@test.local', password: 'AlicePassword123!' }) });
    if (response.status !== 200) throw new Error(`Alice login returned ${response.status}: ${await response.text()}`);
    const aliceCookie = cookieHeader(response.headers.get('set-cookie'));
    console.log('- login created usable cookie: passed');

    response = await fetch(`${BASE_URL}/api/auth/me`, { headers: { cookie: aliceCookie } });
    if (response.status !== 200) throw new Error(`Valid login session returned ${response.status}`);
    console.log('- valid login cookie access: passed');

    response = await fetch(`${BASE_URL}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'bob.http@test.local', password: 'BobPassword123!' }) });
    if (response.status !== 200) throw new Error(`Bob login returned ${response.status}`);
    const bobCookie = cookieHeader(response.headers.get('set-cookie'));

    response = await fetch(`${BASE_URL}/api/account`, { method: 'PATCH', headers: { cookie: bobCookie, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Unauthorized Rename' }) });
    if (response.status !== 403) throw new Error(`Insufficient-role request returned ${response.status}`);
    console.log('- valid session insufficient role: passed');

    response = await fetch(`${BASE_URL}/api/contacts`, { headers: { cookie: bobCookie } });
    if (response.status !== 200) throw new Error(`Bob contacts returned ${response.status}`);
    const bobBody = await response.json();
    if (JSON.stringify(bobBody).includes('PRIVATE ALICE CONTACT')) throw new Error('Cross-account Alice contact leaked to Bob');
    if (!JSON.stringify(bobBody).includes('PRIVATE BOB CONTACT')) throw new Error('Bob account contact missing');
    console.log('- valid session another-account isolation: passed');

    const uploadBucket = 'chat-media';
    const uploadRelativePath = `account-${aliceAccount}/http-integration-${crypto.randomUUID()}.txt`;
    uploadedFilePath = path.join(process.cwd(), 'public', 'uploads', uploadBucket, ...uploadRelativePath.split('/'));
    const uploadForm = new FormData();
    uploadForm.set('bucket', uploadBucket);
    uploadForm.set('path', uploadRelativePath);
    uploadForm.set('file', new Blob(['disposable upload integration test'], { type: 'text/plain' }), 'sample.txt');
    response = await fetch(`${BASE_URL}/api/storage/upload`, { method: 'POST', headers: { cookie: aliceCookie }, body: uploadForm });
    if (response.status !== 200) throw new Error(`Account upload returned ${response.status}: ${await response.text()}`);
    const uploadResult = await response.json();
    if (uploadResult.path !== uploadRelativePath) throw new Error('Upload returned an unexpected storage path');
    console.log('- authenticated account upload: passed');

    const fileUrl = `${BASE_URL}/api/storage/file?bucket=${encodeURIComponent(uploadBucket)}&path=${encodeURIComponent(uploadRelativePath)}`;
    response = await fetch(fileUrl, { headers: { cookie: aliceCookie } });
    if (response.status !== 200 || await response.text() !== 'disposable upload integration test') {
      throw new Error(`Uploaded file could not be read back: ${response.status}`);
    }
    console.log('- uploaded file read-back: passed');

    response = await fetch(fileUrl, { headers: { cookie: bobCookie } });
    if (response.status !== 403) throw new Error(`Cross-account file read returned ${response.status}`);
    console.log('- cross-account file access denial: passed');

    response = await fetch(`${BASE_URL}/api/storage/upload`, {
      method: 'DELETE',
      headers: { cookie: aliceCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ bucket: uploadBucket, paths: [uploadRelativePath] }),
    });
    if (response.status !== 200) throw new Error(`Uploaded file delete returned ${response.status}`);
    if (fs.existsSync(uploadedFilePath)) throw new Error('Uploaded file remains after delete');
    uploadedFilePath = undefined;
    console.log('- uploaded file delete: passed');

    response = await fetch(`${BASE_URL}/api/auth/logout`, { method: 'POST', headers: { cookie: aliceCookie } });
    if (response.status !== 200) throw new Error(`Logout returned ${response.status}`);
    const clearedCookie = cookieHeader(response.headers.get('set-cookie'));
    if (!clearedCookie.includes('=;') && !clearedCookie.endsWith('=')) throw new Error('Logout response did not clear session cookie');
    response = await fetch(`${BASE_URL}/api/auth/me`, { headers: { cookie: aliceCookie } });
    if (response.status !== 401) throw new Error(`Revoked login cookie remained usable after logout: ${response.status}`);
    console.log('- logout invalidates session: passed');

    console.log(`HTTP auth integration verified in disposable database ${TEST_DATABASE}`);
  } finally {
    if (server && !server.killed) {
      server.kill('SIGTERM');
      await Promise.race([
        new Promise((resolve) => server.once('exit', resolve)),
        new Promise((resolve) => setTimeout(resolve, 5000)),
      ]);
      if (server.exitCode === null) server.kill('SIGKILL');
    }
    await pool.end();
    if (uploadedFilePath) await fs.promises.rm(uploadedFilePath, { force: true });
    await admin.query(`DROP DATABASE IF EXISTS \`${TEST_DATABASE}\``);
    await admin.end();
  }
}

main().catch((error) => {
  console.error(`HTTP auth integration failed: ${error.message}`);
  process.exit(1);
});
